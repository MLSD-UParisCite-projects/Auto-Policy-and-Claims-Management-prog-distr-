import fakeredis.aioredis
import httpx
import pytest
from fastapi.testclient import TestClient

from core.errors import PROBLEM_JSON
from core.settings import get_settings
from main import app


class MockUpstream:
    """Mock httpx.AsyncClient qui enregistre les appels sortants de l'API Gateway."""

    def __init__(self, handler) -> None:
        self.handler = handler
        self.calls = []

    async def request(self, method, url, params=None, content=b"", headers=None):
        self.calls.append(
            {
                "method": method,
                "url": str(url),
                "params": dict(params or {}),
                "content": content,
                "headers": {k.lower(): v for k, v in (headers or {}).items()},
            }
        )
        return self.handler(method, str(url), params or {}, headers or {})

    async def aclose(self) -> None:
        pass


@pytest.fixture
def gateway_client(monkeypatch):
    monkeypatch.setenv("REDIS_ENABLED", "false")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    get_settings.cache_clear()
    fake_redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
    with TestClient(app, raise_server_exceptions=False) as client:
        app.state.redis = fake_redis
        yield client
    get_settings.cache_clear()


def _login(client: TestClient, username: str, password: str, ip: str = "10.0.0.1"):
    return client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
        headers={"X-Forwarded-For": ip},
    )


def test_health_and_request_id(gateway_client):
    resp = gateway_client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "UP"
    assert "X-Request-ID" in resp.headers

    ready = gateway_client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["checks"]["redis"] == "UP"


def test_login_me_and_logout_lifecycle(gateway_client):
    # Unauthenticated /me -> 401 problem+json
    r_unauth = gateway_client.get("/api/v1/auth/me")
    assert r_unauth.status_code == 401
    assert r_unauth.headers["content-type"].startswith(PROBLEM_JSON)

    # Wrong password -> 401
    r_bad = _login(gateway_client, "jean", "wrong-password", ip="10.0.0.2")
    assert r_bad.status_code == 401
    assert r_bad.json()["type"] == "https://autoinsure.dev/problems/invalid-credentials"

    # Valid login sets httpOnly cookie and returns user profile
    r_ok = _login(gateway_client, "jean", "jean123", ip="10.0.0.3")
    assert r_ok.status_code == 200
    assert r_ok.json()["user"] == {"sub": "jean", "name": "Jean Dupont", "role": "customer", "clientId": "CLI-001"}
    set_cookie = r_ok.headers.get("set-cookie", "").lower()
    assert "access_token=" in set_cookie
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie

    # /me works with cookie
    r_me = gateway_client.get("/api/v1/auth/me")
    assert r_me.status_code == 200
    assert r_me.json()["user"]["sub"] == "jean"

    # Logout clears cookie -> subsequent /me returns 401
    r_out = gateway_client.post("/api/v1/auth/logout")
    assert r_out.status_code == 204
    assert gateway_client.get("/api/v1/auth/me").status_code == 401


def test_login_rate_limit_blocks_sixth_attempt_with_429(gateway_client):
    ip = "192.168.1.99"
    for _ in range(5):
        resp = _login(gateway_client, "jean", "bad-pass", ip=ip)
        assert resp.status_code == 401

    r6 = _login(gateway_client, "jean", "jean123", ip=ip)
    assert r6.status_code == 429
    assert r6.headers["content-type"].startswith(PROBLEM_JSON)
    assert r6.json()["type"] == "https://autoinsure.dev/problems/rate-limit-exceeded"
    assert "Retry-After" in r6.headers


def test_role_checks_on_protected_routes(gateway_client):
    mock = MockUpstream(lambda m, u, p, h: httpx.Response(200, json={"ok": True}))
    app.state.http_client = mock

    # Unauthenticated -> 401
    assert gateway_client.get("/api/v1/policies").status_code == 401
    assert gateway_client.get("/api/v1/claims").status_code == 401

    # Customer cannot PUT /policies/{id} (admin only) -> 403
    assert _login(gateway_client, "jean", "jean123", ip="10.0.1.1").status_code == 200
    r_403_pol = gateway_client.put("/api/v1/policies/POL-2026-001", json={"status": "SUSPENDED"})
    assert r_403_pol.status_code == 403
    assert r_403_pol.headers["content-type"].startswith(PROBLEM_JSON)

    # Adjuster cannot POST /claims (customer only) -> 403
    assert _login(gateway_client, "claire", "claire123", ip="10.0.1.2").status_code == 200
    r_403_clm = gateway_client.post("/api/v1/claims", json={})
    assert r_403_clm.status_code == 403

    # Admin CAN PUT /policies/{id} -> 200
    assert _login(gateway_client, "admin", "admin123", ip="10.0.1.3").status_code == 200
    r_admin = gateway_client.put("/api/v1/policies/POL-2026-001", json={"status": "SUSPENDED"})
    assert r_admin.status_code == 200


def test_customer_scoping_forces_client_id_and_hides_foreign_claims_with_404(gateway_client):
    def handler(method, url, params, headers):
        if url.endswith("/policies"):
            return httpx.Response(200, json=[{"policyId": "POL-2026-001", "clientId": "CLI-001"}])
        if url.endswith("/claims/CLM-OTHER"):
            return httpx.Response(200, json={"claimId": "CLM-OTHER", "clientId": "CLI-002"})
        if url.endswith("/claims/CLM-OWN"):
            return httpx.Response(200, json={"claimId": "CLM-OWN", "clientId": "CLI-001"})
        return httpx.Response(404, json={"detail": "not found"})

    mock = MockUpstream(handler)
    app.state.http_client = mock

    # Login as customer jean (CLI-001)
    assert _login(gateway_client, "jean", "jean123", ip="10.0.2.1").status_code == 200

    # Customer tries to pass another clientId -> gateway overwrites with CLI-001
    r_pol = gateway_client.get("/api/v1/policies", params={"clientId": "CLI-999"})
    assert r_pol.status_code == 200
    assert mock.calls[-1]["params"]["clientId"] == "CLI-001"

    # Customer can read own claim
    assert gateway_client.get("/api/v1/claims/CLM-OWN").status_code == 200

    # Customer reading someone else's claim -> 404 (never 403!)
    r_foreign = gateway_client.get("/api/v1/claims/CLM-OTHER")
    assert r_foreign.status_code == 404
    assert r_foreign.headers["content-type"].startswith(PROBLEM_JSON)
    assert r_foreign.json()["type"] == "https://autoinsure.dev/problems/claim-not-found"

    # Adjuster CAN read CLM-OTHER -> 200
    assert _login(gateway_client, "claire", "claire123", ip="10.0.2.2").status_code == 200
    assert gateway_client.get("/api/v1/claims/CLM-OTHER").status_code == 200


def test_spoofed_internal_headers_are_stripped_and_replaced_from_jwt(gateway_client):
    mock = MockUpstream(lambda m, u, p, h: httpx.Response(200, json={"claimId": "CLM-1", "clientId": "CLI-001"}))
    app.state.http_client = mock

    assert _login(gateway_client, "jean", "jean123", ip="10.0.3.1").status_code == 200

    resp = gateway_client.get(
        "/api/v1/claims/CLM-1",
        headers={
            "X-User-Role": "admin",
            "X-User-Id": "spoofed-root",
            "X-Client-Id": "CLI-999",
            "X-Request-ID": "req-trace-123",
        },
    )
    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"] == "req-trace-123"

    forwarded_headers = mock.calls[-1]["headers"]
    assert forwarded_headers["x-user-role"] == "customer"
    assert forwarded_headers["x-user-id"] == "jean"
    assert forwarded_headers["x-client-id"] == "CLI-001"
    assert forwarded_headers["x-request-id"] == "req-trace-123"
    assert "cookie" not in forwarded_headers
