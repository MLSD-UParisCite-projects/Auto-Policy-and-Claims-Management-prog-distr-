from datetime import date, timedelta

import pytest
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel.ext.asyncio.session import AsyncSession

from ai import AssessmentOutcome
from ai.prompts import PROMPT_VERSION
from clients.policy_client import PolicyInfo, PolicyNotFoundError
from core.settings import get_settings
from db.session import get_session
from domain.assessment import needs_review_fallback
from main import app
from tests.conftest import make_image


def post(client, photos, description="Choc à l'avant sur un parking"):
    files = [("photos", (f"p{i}.jpg", data, "image/jpeg")) for i, data in enumerate(photos)]
    return client.post("/assessments", files=files, data={"description": description})


def assert_problem(response, status, slug=None):
    assert response.status_code == status, response.text
    assert response.headers["content-type"] == "application/problem+json"
    body = response.json()
    assert body["status"] == status
    if slug:
        assert body["type"].endswith(slug)
    return body


def test_health_endpoints(client):
    body = client.get("/health").json()
    assert body["service"] == "assessment-service"
    assert body["version"] == open("VERSION").read().strip()
    assert body["aiMode"] == "mock"
    assert client.get("/health/live").json() == {"status": "UP"}
    assert client.get("/health/ready").json() == {"status": "UP", "checks": {"database": "UP", "photoStorage": "UP"}}


def test_ready_returns_503_when_database_is_down(client):
    broken = create_async_engine("postgresql+asyncpg://x:y@127.0.0.1:1/none")

    async def broken_session():
        async with AsyncSession(broken) as session:
            yield session

    app.dependency_overrides[get_session] = broken_session
    assert_problem(client.get("/health/ready"), 503, "database-unavailable")


def test_create_assessment_returns_camel_case(client):
    response = post(client, [make_image()])
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "COMPLETED"
    assert len(body["assessmentId"]) == 36
    assert set(body) == {"assessmentId", "status", "assessment", "fraud", "ai"}
    assessment = body["assessment"]
    assert set(assessment) == {
        "isVehiclePhoto",
        "damagedParts",
        "overallSeverity",
        "estimatedCostMinEur",
        "estimatedCostMaxEur",
        "consistentWithDescription",
        "inconsistencies",
        "imageQualityIssues",
        "confidence",
        "needsHumanReview",
        "summary",
    }
    assert [p["part"] for p in assessment["damagedParts"]] == ["front_bumper", "headlight"]


def test_same_input_gives_same_assessment(client):
    photos = [make_image(), make_image("PNG")]
    first = post(client, photos).json()
    second = post(client, photos).json()
    assert first["assessment"] == second["assessment"]
    assert first["assessmentId"] != second["assessmentId"]


def test_type_is_detected_from_bytes_not_declared_type(client):
    files = [("photos", ("car.gif", make_image("WEBP"), "application/octet-stream"))]
    assert client.post("/assessments", files=files, data={"description": "x"}).status_code == 201


def test_all_formats_and_max_photos_accepted(client):
    photos = [make_image("JPEG"), make_image("PNG"), make_image("WEBP")] * 2
    assert post(client, photos).status_code == 201


def test_too_many_photos(client):
    body = assert_problem(post(client, [make_image()] * 7), 422)
    assert body["errors"][0]["field"] == "photos"


def test_photo_too_large(client):
    data = make_image("PNG") + b"\x00" * get_settings().max_photo_bytes
    body = assert_problem(post(client, [make_image(), data]), 413, "photo-too-large")
    assert "n°2" in body["detail"]


@pytest.mark.parametrize("data", [b"", b"%PDF-1.7 fake", b"GIF89a" + b"\x00" * 30, b"<svg/>"])
def test_unsupported_media_type(client, data):
    assert_problem(post(client, [data]), 415, "unsupported-media-type")


def test_image_with_too_many_pixels(client):
    huge = make_image("PNG", size=(5000, 5000), mode="1", color=0)
    body = assert_problem(post(client, [huge]), 413, "image-too-large")
    assert "24 mégapixels" in body["detail"]


def test_corrupt_image(client):
    assert_problem(post(client, [b"\xff\xd8\xff\xe0" + b"\x00" * 50]), 400, "invalid-image")


@pytest.mark.parametrize("description", ["", "a" * 2001, "bad\x00byte"])
def test_invalid_description(client, description):
    body = assert_problem(post(client, [make_image()], description), 422)
    assert body["errors"][0]["field"] == "description"


def test_missing_photos(client):
    response = client.post("/assessments", data={"description": "x"})
    body = assert_problem(response, 422)
    assert body["errors"][0]["field"] == "photos"


def test_openapi_documents_full_schema(client):
    spec = client.get("/openapi.json").json()
    schemas = spec["components"]["schemas"]
    assessment = schemas["DamageAssessment"]["properties"]
    assert "damagedParts" in assessment and "needsHumanReview" in assessment
    assert set(schemas["CarPart"]["enum"]) >= {"front_bumper", "windshield", "other"}
    assert schemas["Severity"]["enum"] == ["minor", "moderate", "severe"]
    operation = spec["paths"]["/assessments"]["post"]
    form_ref = operation["requestBody"]["content"]["multipart/form-data"]["schema"]["$ref"].split("/")[-1]
    photos = schemas[form_ref]["properties"]["photos"]
    assert (photos["minItems"], photos["maxItems"]) == (1, 6)
    for code in ("400", "413", "415", "422"):
        assert "application/problem+json" in operation["responses"][code]["content"]
    assert "HTTPValidationError" not in schemas


def test_request_id_is_echoed(client):
    response = client.get("/health", headers={"X-Request-ID": "abc-123"})
    assert response.headers["X-Request-ID"] == "abc-123"


def test_unknown_route_is_problem_json(client):
    assert_problem(client.get("/nope"), 404)


def test_response_carries_ai_audit(client):
    ai = post(client, [make_image()]).json()["ai"]
    assert ai["provider"] == "mock" and ai["model"] == "mock"
    assert ai["promptVersion"] == PROMPT_VERSION
    assert ai["latencyMs"] >= 0
    assert ai["fallbackReason"] is None


def test_provider_failure_still_returns_an_assessment(client):
    class Failing:
        provider = "claude"

        async def assess(self, images, description):
            return AssessmentOutcome(
                needs_review_fallback(), "claude", "claude-opus-5-5", PROMPT_VERSION, 0, 0, "refusal"
            )

    previous = app.state.assessor
    app.state.assessor = Failing()
    try:
        body = post(client, [make_image()]).json()
    finally:
        app.state.assessor = previous
    assert body["status"] == "COMPLETED"
    assert body["assessment"]["needsHumanReview"] is True
    assert body["ai"] == {
        "provider": "claude",
        "model": "claude-opus-5-5",
        "promptVersion": PROMPT_VERSION,
        "inputTokens": 0,
        "outputTokens": 0,
        "latencyMs": body["ai"]["latencyMs"],
        "fallbackReason": "refusal",
    }


class FakePolicyClient:
    def __init__(self, result=None, error=None):
        self.result, self.error, self.calls = result, error, []

    async def get_policy(self, policy_id):
        self.calls.append(policy_id)
        if self.error:
            raise self.error
        return self.result

    async def close(self):
        pass


POLICY = PolicyInfo("POL-2026-000001", "CLI-1", "ACTIVE", 15000, date(2024, 1, 10))


@pytest.fixture
def policy_client():
    fake = FakePolicyClient(POLICY)
    previous = app.state.policy_client
    app.state.policy_client = fake
    yield fake
    app.state.policy_client = previous


def post_claim(client, **fields):
    data = {"description": "Rayure légère sur le capot", "policyId": "POL-2026-000001"}
    data.update({"incidentDate": date.today().isoformat(), "claimedAmount": "300"})
    data.update({k: v for k, v in fields.items() if v is not None})
    for key in [k for k, v in fields.items() if v is None]:
        data.pop(key)
    return client.post("/assessments", files=[("photos", ("p.jpg", make_image(), "image/jpeg"))], data=data)


def test_assessment_with_claim_context_has_fraud_score(client, policy_client):
    response = post_claim(client)
    assert response.status_code == 201, response.text
    fraud = response.json()["fraud"]
    assert policy_client.calls == ["POL-2026-000001"]
    assert set(fraud) == {"score", "level", "mlScore", "reasons", "topFeatures", "modelVersion"}
    assert fraud["level"] == "LOW"
    assert 0 <= fraud["score"] <= 1
    assert {"name", "value", "typical", "deviation"} == set(fraud["topFeatures"][0])


def test_suspicious_claim_is_flagged(client, policy_client):
    old = (date.today() - timedelta(days=60)).isoformat()
    fraud = post_claim(client, incidentDate=old, claimedAmount="14000", claimsLast12Months="3").json()["fraud"]
    assert fraud["level"] in ("MEDIUM", "HIGH")
    assert any("plafond" in reason for reason in fraud["reasons"])
    assert any("après les faits" in reason for reason in fraud["reasons"])


def test_without_claim_context_fraud_is_null(client, policy_client):
    assert post(client, [make_image()]).json()["fraud"] is None
    assert policy_client.calls == []


@pytest.mark.parametrize("missing", ["policyId", "incidentDate", "claimedAmount"])
def test_incomplete_claim_context(client, policy_client, missing):
    assert_problem(post_claim(client, **{missing: None}), 400, "incomplete-claim-context")


def test_incident_in_future(client, policy_client):
    tomorrow = (date.today() + timedelta(days=2)).isoformat()
    assert_problem(post_claim(client, incidentDate=tomorrow), 400, "incident-in-future")


def test_unknown_policy(client):
    previous = app.state.policy_client
    app.state.policy_client = FakePolicyClient(error=PolicyNotFoundError("POL-X"))
    try:
        assert_problem(post_claim(client, policyId="POL-X"), 404, "policy-not-found")
    finally:
        app.state.policy_client = previous


def test_policy_service_down_still_returns_assessment(client):
    previous = app.state.policy_client
    app.state.policy_client = FakePolicyClient(None)
    try:
        body = post_claim(client).json()
    finally:
        app.state.policy_client = previous
    assert body["status"] == "COMPLETED"
    assert body["fraud"] is None


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("incidentDate", "000000"),
        ("incidentDate", "15/12/2026"),
        ("claimedAmount", "-5"),
        ("claimedAmount", "0"),
        ("claimedAmount", "inf"),
        ("claimedAmount", "99999999"),
        ("claimsLast12Months", "-1"),
        ("policyId", "x" * 65),
    ],
)
def test_invalid_claim_fields(client, policy_client, field, value):
    body = assert_problem(post_claim(client, **{field: value}), 422)
    assert body["errors"][0]["field"] == field
