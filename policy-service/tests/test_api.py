import io
import json
import logging

import pytest
from fastapi.testclient import TestClient

from core.logging import JsonFormatter
from main import app

PROBLEM_JSON = "application/problem+json"


@pytest.fixture
def client():
    return TestClient(app, raise_server_exceptions=False)


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "UP"


def test_not_found_is_problem_json(client):
    r = client.get("/policies/NOPE")
    assert r.status_code == 404
    assert r.headers["content-type"] == PROBLEM_JSON
    body = r.json()
    assert body["title"] == "Not Found"
    assert body["status"] == 404
    assert body["instance"] == "/policies/NOPE"
    assert "NOPE" in body["detail"]


def test_unknown_route_is_problem_json(client):
    r = client.get("/does-not-exist")
    assert r.status_code == 404
    assert r.headers["content-type"] == PROBLEM_JSON


def test_validation_error_lists_fields(client):
    r = client.post("/policies", json={"policyId": "X1", "startDate": "abc", "premiumAmount": -5})
    assert r.status_code == 422
    assert r.headers["content-type"] == PROBLEM_JSON
    fields = {e["field"] for e in r.json()["errors"]}
    assert {"startDate", "premiumAmount"} <= fields


def test_model_level_validation_error(client):
    r = client.post(
        "/policies",
        json={"policyId": "X2", "startDate": "2026-05-01", "endDate": "2026-01-01"},
    )
    assert r.status_code == 422
    assert r.json()["errors"][0]["field"] == "body"


def test_conflict_is_problem_json(client):
    r = client.post("/policies", json={"policyId": "POL-2026-001"})
    assert r.status_code == 409
    assert r.headers["content-type"] == PROBLEM_JSON


def test_unhandled_error_hides_details(client, monkeypatch):
    from controllers import policy_controller

    def boom(_):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(policy_controller, "_to_response", boom)
    r = client.get("/policies/POL-2026-001")
    assert r.status_code == 500
    assert r.headers["content-type"] == PROBLEM_JSON
    assert "secret" not in r.text


def test_request_id_is_propagated(client):
    r = client.get("/health", headers={"X-Request-ID": "abc-123"})
    assert r.headers["X-Request-ID"] == "abc-123"


def test_request_id_is_generated(client):
    r = client.get("/health")
    assert len(r.headers["X-Request-ID"]) == 36


def test_request_log_is_json(client):
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter("policy-service"))
    logger = logging.getLogger("policy-service")
    logger.addHandler(handler)
    try:
        client.get("/policies", headers={"X-Request-ID": "log-test"})
        client.get("/health", headers={"X-Request-ID": "quiet-test"})
    finally:
        logger.removeHandler(handler)
    lines = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert not any(line.get("request_id") == "quiet-test" for line in lines)
    entry = next(line for line in lines if line.get("request_id") == "log-test")
    assert entry["message"] == "request"
    assert entry["path"] == "/policies"
    assert entry["status"] == 200
    assert entry["service"] == "policy-service"
    assert "duration_ms" in entry
