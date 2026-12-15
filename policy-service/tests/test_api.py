import io
import json
import logging

import pytest

from core.logging import JsonFormatter

PROBLEM_JSON = "application/problem+json"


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


def test_liveness(client):
    assert client.get("/health/live").json() == {"status": "UP"}


def test_readiness(client):
    r = client.get("/health/ready")
    assert r.status_code == 200
    assert r.json() == {"status": "UP", "checks": {"database": "UP", "redis": "DISABLED"}}


def test_readiness_when_database_is_down(client):
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlmodel.ext.asyncio.session import AsyncSession

    from db.session import get_session
    from main import app

    dead = create_async_engine("postgresql+asyncpg://x:x@127.0.0.1:1/x")

    async def broken_session():
        async with AsyncSession(dead) as session:
            yield session

    app.dependency_overrides[get_session] = broken_session
    r = client.get("/health/ready")
    assert r.status_code == 503
    assert r.headers["content-type"] == "application/problem+json"
    assert r.json()["type"].endswith("/database-unavailable")


def test_version_comes_from_version_file(client):
    from pathlib import Path

    assert client.get("/health").json()["version"] == (Path(__file__).parent.parent / "VERSION").read_text().strip()


@pytest.mark.parametrize("reachable, expected", [(True, "UP"), (False, "DOWN")])
def test_readiness_reports_redis(client, reachable, expected):
    from fakeredis import FakeAsyncRedis
    from redis.asyncio import Redis

    from main import app

    app.state.redis = FakeAsyncRedis() if reachable else Redis.from_url("redis://127.0.0.1:1/0")
    try:
        r = client.get("/health/ready")
    finally:
        del app.state.redis
    assert r.status_code == 200
    assert r.json()["checks"]["redis"] == expected
