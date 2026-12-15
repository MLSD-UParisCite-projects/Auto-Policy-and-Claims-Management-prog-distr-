import io
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from clients.policy_client import PolicyInfo
from main import app
from storage.photos import PhotoStore
from tests.conftest import make_image


class PolicyDirectory:
    async def get_policy(self, policy_id):
        return PolicyInfo(policy_id, f"CLI-{policy_id}", "ACTIVE", 15000, date(2024, 1, 10))

    async def close(self):
        pass


@pytest.fixture
def api(client):
    previous = app.state.policy_client
    app.state.policy_client = PolicyDirectory()
    yield client
    app.state.policy_client = previous


def create(api, photos=None, policy="POL-A", headers=None, amount="300", description="Rayure légère sur le capot"):
    photos = photos or [make_image()]
    files = [("photos", (f"p{i}.jpg", data, "image/jpeg")) for i, data in enumerate(photos)]
    data = {"description": description}
    if policy:
        data.update({"policyId": policy, "incidentDate": date.today().isoformat(), "claimedAmount": amount})
    return api.post("/assessments", files=files, data=data, headers=headers or {})


def test_created_assessment_can_be_read_back(api):
    response = create(api, [make_image(), make_image("PNG", color=(10, 200, 10))])
    assert response.status_code == 201, response.text
    created = response.json()
    assessment_id = created["assessmentId"]
    assert response.headers["Location"] == f"/assessments/{assessment_id}"

    summary = api.get(f"/assessments/{assessment_id}").json()
    assessment = created["assessment"]
    assert summary["assessmentId"] == assessment_id
    assert summary["policyId"] == "POL-A"
    assert summary["clientId"] == "CLI-POL-A"
    assert summary["severity"] == assessment["overallSeverity"]
    assert summary["costMin"] == assessment["estimatedCostMinEur"]
    assert summary["costMax"] == assessment["estimatedCostMaxEur"]
    assert summary["aiConsistent"] == assessment["consistentWithDescription"]
    assert summary["needsHumanReview"] == assessment["needsHumanReview"]
    assert summary["fraudScore"] == created["fraud"]["score"]
    assert summary["fraudLevel"] == created["fraud"]["level"]
    assert summary["reasons"] == created["fraud"]["reasons"]
    assert summary["summary"] == assessment["summary"]
    assert summary["photoCount"] == 2
    assert summary["details"]["assessment"] == assessment
    assert summary["details"]["fraud"] == created["fraud"]
    assert summary["details"]["ai"] == created["ai"]


def test_summary_matches_the_claim_service_contract(api):
    assessment_id = create(api).json()["assessmentId"]
    summary = api.get(f"/assessments/{assessment_id}").json()
    contract = {
        "assessmentId",
        "severity",
        "costMin",
        "costMax",
        "aiConsistent",
        "needsHumanReview",
        "fraudScore",
        "fraudLevel",
        "reasons",
        "summary",
    }
    assert contract <= set(summary)


def test_assessment_without_claim_context_has_no_fraud(api):
    assessment_id = create(api, policy=None).json()["assessmentId"]
    summary = api.get(f"/assessments/{assessment_id}").json()
    assert (summary["fraudScore"], summary["fraudLevel"], summary["reasons"]) == (None, None, [])
    assert summary["policyId"] is None


def test_unknown_assessment(api):
    response = api.get(f"/assessments/{uuid.uuid4()}")
    assert response.status_code == 404
    assert response.json()["type"].endswith("assessment-not-found")
    assert api.get("/assessments/not-a-uuid").status_code == 422


def test_photo_is_served_resized_and_without_metadata(api):
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    original = make_image(size=(4000, 3000), exif=exif.tobytes())
    assessment_id = create(api, [original]).json()["assessmentId"]
    response = api.get(f"/assessments/{assessment_id}/photos/1")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "private" in response.headers["cache-control"]
    with Image.open(io.BytesIO(response.content)) as img:
        assert max(img.size) == 1568
        assert not img.getexif()


def test_missing_photo_number(api):
    assessment_id = create(api).json()["assessmentId"]
    assert api.get(f"/assessments/{assessment_id}/photos/2").json()["type"].endswith("photo-not-found")
    assert api.get(f"/assessments/{assessment_id}/photos/7").status_code == 422
    assert api.get(f"/assessments/{uuid.uuid4()}/photos/1").status_code == 404


def test_identical_photos_are_stored_once(api):
    photo = make_image()
    create(api, [photo], policy="POL-A")
    create(api, [photo], policy="POL-A")
    files = [p for p in app.state.photo_store.root.rglob("*") if p.is_file()]
    assert len(files) == 1
    assert files[0].name.endswith(".jpg")
    assert not [p for p in app.state.photo_store.root.rglob(".upload-*")]


def test_photo_reused_on_another_policy_is_a_red_flag(api):
    photo = make_image(color=(30, 60, 200))
    first = create(api, [photo], policy="POL-A").json()
    again_same_policy = create(api, [photo], policy="POL-A").json()
    other_policy = create(api, [make_image(), photo], policy="POL-B").json()
    assert not any("déjà été utilisée" in r for r in again_same_policy["fraud"]["reasons"])
    reasons = [r for r in other_policy["fraud"]["reasons"] if "déjà été utilisée" in r]
    assert reasons == [f"La photo n°2 a déjà été utilisée dans l'expertise {first['assessmentId']} (police POL-A)."]
    assert other_policy["fraud"]["score"] > first["fraud"]["score"]


def test_customer_reads_only_own_assessments(api):
    owner = {"X-User-Role": "customer", "X-Client-Id": "CLI-POL-A"}
    assessment_id = create(api, headers=owner).json()["assessmentId"]
    for path in (f"/assessments/{assessment_id}", f"/assessments/{assessment_id}/photos/1"):
        assert api.get(path, headers=owner).status_code == 200
        assert api.get(path, headers={"X-User-Role": "adjuster"}).status_code == 200
        assert api.get(path, headers={"X-User-Role": "admin"}).status_code == 200
        assert api.get(path).status_code == 200
        stranger = {"X-User-Role": "customer", "X-Client-Id": "CLI-OTHER"}
        assert api.get(path, headers=stranger).status_code == 404


@pytest.mark.parametrize(
    "headers",
    [{"X-User-Role": "hacker"}, {"X-User-Role": "customer"}],
)
def test_invalid_caller_is_forbidden(api, headers):
    assessment_id = create(api).json()["assessmentId"]
    response = api.get(f"/assessments/{assessment_id}", headers=headers)
    assert response.status_code == 403
    assert response.headers["content-type"] == "application/problem+json"


def test_customer_cannot_use_someone_elses_policy(api):
    response = create(api, headers={"X-User-Role": "customer", "X-Client-Id": "CLI-OTHER"})
    assert response.status_code == 403
    assert response.json()["type"].endswith("policy-not-owned")


def test_customer_without_claim_context_owns_the_assessment(api):
    owner = {"X-User-Role": "customer", "X-Client-Id": "CLI-9"}
    assessment_id = create(api, policy=None, headers=owner).json()["assessmentId"]
    assert api.get(f"/assessments/{assessment_id}").json()["clientId"] == "CLI-9"


def test_assessment_survives_a_restart(engine, client, tmp_path):
    app.state.policy_client = PolicyDirectory()
    created = create(client, [make_image(color=(1, 2, 3)), make_image("WEBP")]).json()
    photo = client.get(f"/assessments/{created['assessmentId']}/photos/2").content
    store_root = app.state.photo_store.root
    with TestClient(app, raise_server_exceptions=False) as restarted:
        app.state.photo_store = PhotoStore(store_root)
        summary = restarted.get(f"/assessments/{created['assessmentId']}").json()
        assert summary["details"]["assessment"] == created["assessment"]
        assert summary["photoCount"] == 2
        assert restarted.get(f"/assessments/{created['assessmentId']}/photos/2").content == photo


def test_ready_fails_when_photo_storage_is_missing(api, tmp_path):
    app.state.photo_store = PhotoStore(tmp_path / "does-not-exist")
    response = api.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["type"].endswith("photo-storage-unavailable")


def test_photo_store_rejects_paths_outside_root(tmp_path):
    store = PhotoStore(tmp_path / "photos")
    store.ensure_ready()
    (tmp_path / "secret.txt").write_text("x")
    assert store.resolve("../secret.txt") is None
    assert store.resolve("ab/missing.jpg") is None
    relative = store.save("ab" + "0" * 62, "image/png", b"png")
    assert relative == "ab/ab" + "0" * 62 + ".png"
    assert store.resolve(relative).read_bytes() == b"png"
    assert store.save("ab" + "0" * 62, "image/png", b"other") == relative
    assert store.resolve(relative).read_bytes() == b"png"


def test_failed_write_leaves_no_temp_file(tmp_path, monkeypatch):
    store = PhotoStore(tmp_path / "photos")
    store.ensure_ready()

    def broken_replace(src, dst):
        raise OSError("disk full")

    monkeypatch.setattr("storage.photos.os.replace", broken_replace)
    with pytest.raises(OSError):
        store.save("cd" + "1" * 62, "image/jpeg", b"jpeg")
    assert list((tmp_path / "photos").rglob("*.jpg")) == []
    assert list((tmp_path / "photos").rglob(".upload-*")) == []
