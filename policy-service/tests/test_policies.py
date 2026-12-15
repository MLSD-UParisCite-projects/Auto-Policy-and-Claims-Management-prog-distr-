import pytest

NEW_POLICY = {
    "policyId": "POL-2026-003",
    "clientName": "Ali Ben",
    "vehicleModel": "Dacia Sandero",
    "premiumAmount": 380,
    "clientId": "CLI-003",
    "coverageType": "TIERS",
    "startDate": "2026-03-01",
    "endDate": "2027-02-28",
    "vehicleYear": 2019,
    "vehicleValue": 9000,
    "driverBirthDate": "2001-06-02",
    "bonusMalus": 1.0,
}


def test_list_is_paginated(client):
    r = client.get("/policies")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["size"] == 20
    assert [p["policyId"] for p in body["items"]] == ["POL-2026-001", "POL-2026-002"]


def test_pagination_pages(client):
    r = client.get("/policies?page=2&size=1")
    body = r.json()
    assert body["total"] == 2
    assert [p["policyId"] for p in body["items"]] == ["POL-2026-002"]


def test_pagination_limits(client):
    assert client.get("/policies?page=0").status_code == 422
    assert client.get("/policies?size=101").status_code == 422


def test_list_filters(client):
    assert client.get("/policies?clientId=CLI-001").json()["total"] == 1
    client.patch("/policies/POL-2026-002/status?status=SUSPENDED", headers={"If-Match": '"1"'})
    body = client.get("/policies?status=SUSPENDED").json()
    assert [p["policyId"] for p in body["items"]] == ["POL-2026-002"]


def test_get_seeded_policy_has_new_fields(client):
    body = client.get("/policies/POL-2026-001").json()
    assert body["bonusMalus"] == 0.85
    assert body["vehicleYear"] == 2021
    assert body["driverBirthDate"] == "1992-04-17"
    assert body["version"] == 1
    assert "createdAt" in body and "updatedAt" in body


def test_create_and_read_back(client):
    r = client.post("/policies", json=NEW_POLICY)
    assert r.status_code == 201
    assert r.json()["version"] == 1
    body = client.get("/policies/POL-2026-003").json()
    assert body["vehicleValue"] == 9000
    assert client.get("/policies").json()["total"] == 3


def test_create_duplicate_is_409(client):
    assert client.post("/policies", json=NEW_POLICY).status_code == 201
    assert client.post("/policies", json=NEW_POLICY).status_code == 409


def test_create_rejects_bad_new_fields(client):
    bad = {**NEW_POLICY, "bonusMalus": 4.0, "vehicleYear": 1900, "vehicleValue": -1}
    r = client.post("/policies", json=bad)
    assert r.status_code == 422
    fields = {e["field"] for e in r.json()["errors"]}
    assert {"bonusMalus", "vehicleYear", "vehicleValue"} <= fields


def test_create_rejects_future_birth_date(client):
    r = client.post("/policies", json={**NEW_POLICY, "driverBirthDate": "2999-01-01"})
    assert r.status_code == 422


def test_update_increments_version(client):
    payload = {k: v for k, v in NEW_POLICY.items() if k != "policyId"}
    r = client.put("/policies/POL-2026-001", json={**payload, "premiumAmount": 600}, headers={"If-Match": '"1"'})
    assert r.status_code == 200
    assert r.headers["ETag"] == '"2"'
    body = r.json()
    assert body["premiumAmount"] == 600
    assert body["version"] == 2
    assert body["updatedAt"] >= body["createdAt"]


def test_update_unknown_is_404(client):
    payload = {k: v for k, v in NEW_POLICY.items() if k != "policyId"}
    assert client.put("/policies/NOPE", json=payload).status_code == 404
    assert client.put("/policies/NOPE", json=payload, headers={"If-Match": '"1"'}).status_code == 404


def test_patch_status(client):
    r = client.patch("/policies/POL-2026-001/status?status=SUSPENDED", headers={"If-Match": '"1"'})
    assert r.json()["status"] == "SUSPENDED"
    assert r.json()["version"] == 2


def test_delete(client):
    assert client.delete("/policies/POL-2026-002").status_code == 204
    assert client.get("/policies/POL-2026-002").status_code == 404
    assert client.delete("/policies/POL-2026-002").status_code == 404


def test_validity(client):
    ok = client.get("/policies/POL-2026-001/validity?date=2026-06-15").json()
    assert ok["valid"] is True and ok["reasons"] == []
    expired = client.get("/policies/POL-2026-001/validity?date=2027-01-05").json()
    assert expired["valid"] is False
    no_dates = client.get("/policies/POL-2026-002/validity").json()
    assert no_dates["valid"] is False


def test_data_survives_new_client(engine, client):
    client.post("/policies", json=NEW_POLICY)
    from fastapi.testclient import TestClient

    from main import app

    with TestClient(app) as other:
        assert other.get("/policies/POL-2026-003").status_code == 200


def test_huge_page_number_is_rejected_not_a_server_error(client):
    assert client.get("/policies?page=166763693323441368203264").status_code == 422


@pytest.mark.parametrize("value", ["000000", "1700000000", "2026-6-1", "15/06/2026"])
def test_dates_must_be_iso(client, value):
    assert client.get(f"/policies/POL-2026-001/validity?date={value}").status_code == 422
    r = client.post("/policies", json={**NEW_POLICY, "startDate": value})
    assert r.status_code == 422


def test_numeric_json_date_is_rejected(client):
    assert client.post("/policies", json={**NEW_POLICY, "startDate": 0}).status_code == 422


def test_openapi_documents_problem_json(client):
    spec = client.get("/openapi.json").json()
    responses = spec["paths"]["/policies/{policy_id}"]["put"]["responses"]
    assert set(responses) >= {"200", "404", "412", "422", "428"}
    assert list(responses["412"]["content"]) == ["application/problem+json"]


def test_policy_id_longer_than_column_is_rejected(client):
    assert client.post("/policies", json={**NEW_POLICY, "policyId": "P" * 65}).status_code == 422


@pytest.mark.parametrize("field, value", [("premiumAmount", False), ("vehicleYear", True), ("vehicleValue", "1e400")])
def test_numbers_are_not_coerced(client, field, value):
    assert client.post("/policies", json={**NEW_POLICY, field: value}).status_code == 422


@pytest.mark.parametrize("path", ["/policies/POL%00", "/policies/POL%00/validity", "/policies?clientId=CLI%00"])
def test_nul_bytes_are_rejected(client, path):
    assert client.get(path).status_code == 422


def test_text_with_nul_byte_is_rejected(client):
    assert client.post("/policies", json={**NEW_POLICY, "clientName": "Ali\u0000"}).status_code == 422


def test_absurd_amounts_are_rejected(client):
    assert client.post("/policies", json={**NEW_POLICY, "premiumAmount": 9e307}).status_code == 422
