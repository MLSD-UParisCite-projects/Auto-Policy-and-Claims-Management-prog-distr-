from datetime import date, timedelta

from controllers import claim_controller
from core.errors import PROBLEM_JSON

ACTIVE_POLICY = {
    "policyId": "POL-2026-001",
    "clientId": "CLI-001",
    "status": "ACTIVE",
    "deductible": 300.0,
    "coverageLimit": 25000.0,
}

SUSPENDED_POLICY = {
    "policyId": "POL-2026-002",
    "clientId": "CLI-002",
    "status": "SUSPENDED",
    "deductible": 300.0,
    "coverageLimit": 25000.0,
}


def _async_return(value):
    async def _inner(_pid: str):
        return value

    return _inner


def _valid_payload(**overrides):
    data = {
        "policyId": "POL-2026-001",
        "incidentDate": date.today().isoformat(),
        "description": "Collision légère à l'arrière lors d'un freinage brusque.",
        "claimedAmount": 1500.0,
        "atFault": False,
    }
    data.update(overrides)
    return data


def test_health_check_and_request_id(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "UP"
    assert resp.json()["service"] == "claim-service"
    assert "X-Request-ID" in resp.headers

    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "READY"


def test_list_claims_and_filters(client):
    resp = client.get("/claims")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 2
    assert "claimId" in items[0]

    filtered = client.get("/claims", params={"status": "APPROVED", "policyId": "POL-2026-001"})
    assert filtered.status_code == 200
    assert [c["claimId"] for c in filtered.json()] == ["CLM-2026-001"]


def test_get_claim_not_found_returns_problem_json(client):
    resp = client.get("/claims/CLM-UNKNOWN")
    assert resp.status_code == 404
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    body = resp.json()
    assert body["status"] == 404
    assert body["type"] == "https://autoinsure.dev/problems/claim-not-found"
    assert body["instance"] == "/claims/CLM-UNKNOWN"


def test_create_claim_invalid_claimed_amount_returns_422_problem_json(client):
    resp = client.post("/claims", json=_valid_payload(claimedAmount="abc"))
    assert resp.status_code == 422
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    body = resp.json()
    assert body["status"] == 422
    assert body["title"]
    assert any(err["field"] == "claimedAmount" for err in body["errors"])


def test_create_claim_future_incident_date_returns_422_problem_json(client):
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    resp = client.post("/claims", json=_valid_payload(incidentDate=tomorrow))
    assert resp.status_code == 422
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)


def test_create_claim_short_description_returns_422(client):
    resp = client.post("/claims", json=_valid_payload(description="Trop"))
    assert resp.status_code == 422
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)


def test_create_claim_active_policy_success_and_snake_case(client, monkeypatch):
    monkeypatch.setattr(claim_controller, "fetch_policy", _async_return(ACTIVE_POLICY))

    payload = {
        "policy_id": "POL-2026-001",
        "incident_date": date.today().isoformat(),
        "description": "Dégradation de la portière gauche sur un parking.",
        "claimed_amount": 1500.0,
        "at_fault": True,
    }
    resp = client.post("/claims", json=payload)
    assert resp.status_code == 201
    body = resp.json()
    assert body["claimId"].startswith("CLM-")
    assert body["clientId"] == "CLI-001"
    assert body["status"] == "UNDER_REVIEW"
    assert body["approvedAmount"] == 1200.0
    assert body["atFault"] is True
    assert len(body["timeline"]) == 2

    # Verify persisted across subsequent GET request
    fetched = client.get(f"/claims/{body['claimId']}")
    assert fetched.status_code == 200
    assert fetched.json()["clientId"] == "CLI-001"
    assert len(fetched.json()["timeline"]) == 2


def test_create_claim_suspended_policy_is_rejected(client, monkeypatch):
    monkeypatch.setattr(claim_controller, "fetch_policy", _async_return(SUSPENDED_POLICY))

    resp = client.post("/claims", json=_valid_payload(policyId="POL-2026-002"))
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "REJECTED"
    assert body["approvedAmount"] == 0.0
    assert "SUSPENDED" in body["rejectionReason"]


def test_create_claim_unknown_policy_returns_404_problem_json(client, monkeypatch):
    monkeypatch.setattr(claim_controller, "fetch_policy", _async_return(None))

    resp = client.post("/claims", json=_valid_payload(policyId="POL-9999"))
    assert resp.status_code == 404
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    assert resp.json()["type"] == "https://autoinsure.dev/problems/policy-not-found"


def test_create_claim_duplicate_id_returns_409_problem_json(client, monkeypatch):
    monkeypatch.setattr(claim_controller, "fetch_policy", _async_return(ACTIVE_POLICY))

    resp = client.post("/claims", json=_valid_payload(claimId="CLM-2026-001"))
    assert resp.status_code == 409
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    assert resp.json()["type"] == "https://autoinsure.dev/problems/claim-already-exists"


def test_update_patch_delete_claim(client, monkeypatch):
    monkeypatch.setattr(claim_controller, "fetch_policy", _async_return(ACTIVE_POLICY))

    put_resp = client.put("/claims/CLM-2026-001", json=_valid_payload(claimedAmount=2000.0))
    assert put_resp.status_code == 200
    assert put_resp.json()["approvedAmount"] == 1700.0
    assert put_resp.json()["version"] == 2

    patch_resp = client.patch("/claims/CLM-2026-001/status", params={"status": "APPROVED"})
    assert patch_resp.status_code == 200
    assert patch_resp.headers.get("Deprecation") == "true"
    assert patch_resp.json()["status"] == "APPROVED"

    del_resp = client.delete("/claims/CLM-2026-001")
    assert del_resp.status_code == 204
    assert client.get("/claims/CLM-2026-001").status_code == 404


def test_get_claim_includes_timeline(client):
    resp = client.get("/claims/CLM-2026-001")
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["timeline"]) == 3
    assert body["timeline"][0]["from"] is None
    assert body["timeline"][0]["to"] == "SUBMITTED"
    assert body["timeline"][-1]["to"] == "APPROVED"


def test_transitions_endpoint_full_flow_and_errors(client):
    r_403 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "approve"},
        headers={"X-User-Role": "customer"},
    )
    assert r_403.status_code == 403
    assert r_403.headers["content-type"].startswith(PROBLEM_JSON)

    r_422 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "reject"},
        headers={"X-User-Role": "adjuster"},
    )
    assert r_422.status_code == 422
    assert r_422.headers["content-type"].startswith(PROBLEM_JSON)

    r_409 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "mark_paid"},
        headers={"X-User-Role": "admin"},
    )
    assert r_409.status_code == 409
    assert r_409.headers["content-type"].startswith(PROBLEM_JSON)

    r1 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "request_info", "reason": "Ajouter une photo du pare-brise"},
        headers={"X-User-Role": "adjuster", "X-User-Id": "claire"},
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "INFO_REQUESTED"

    r2 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "provide_info", "reason": "Photo envoyée"},
        headers={"X-User-Role": "customer", "X-User-Id": "jean"},
    )
    assert r2.status_code == 200
    assert r2.json()["status"] == "UNDER_REVIEW"

    r3 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "approve"},
        headers={"X-User-Role": "adjuster", "X-User-Id": "claire"},
    )
    assert r3.status_code == 200
    assert r3.json()["status"] == "APPROVED"

    r4 = client.post(
        "/claims/CLM-2026-002/transitions",
        json={"action": "mark_paid"},
        headers={"X-User-Role": "admin", "X-User-Id": "admin"},
    )
    assert r4.status_code == 200
    body = r4.json()
    assert body["status"] == "PAID"
    assert [e["action"] for e in body["timeline"][-4:]] == [
        "request_info",
        "provide_info",
        "approve",
        "mark_paid",
    ]


def test_unhandled_exception_returns_500_problem_json_without_stacktrace(client, monkeypatch):
    async def boom(_pid: str):
        raise RuntimeError("secret-internal-failure")

    monkeypatch.setattr(claim_controller, "fetch_policy", boom)
    resp = client.post("/claims", json=_valid_payload())
    assert resp.status_code == 500
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    body = resp.json()
    assert body["status"] == 500
    assert "secret-internal-failure" not in str(body)
