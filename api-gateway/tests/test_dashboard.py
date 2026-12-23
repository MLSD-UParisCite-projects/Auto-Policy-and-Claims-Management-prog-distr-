import fakeredis.aioredis
import httpx
import pytest
from fastapi.testclient import TestClient

from core.errors import PROBLEM_JSON
from core.settings import get_settings
from main import app

POLICY_STATS = {
    "total": 4,
    "countByStatus": {"ACTIVE": 3, "SUSPENDED": 1},
    "premiumsTotal": 2000.0,
    "avgBonusMalus": 0.95,
    "byCoverage": {
        "TOUS_RISQUES": {"count": 2, "premiumsTotal": 1400.0},
        "TIERS": {"count": 2, "premiumsTotal": 600.0},
    },
}

CLAIM_STATS = {
    "total": 5,
    "countByStatus": {"APPROVED": 2, "UNDER_REVIEW": 2, "REJECTED": 1},
    "stpRate": 0.2,
    "avgCycleHours": 14.5,
    "approvedTotal": 1500.0,
    "last30Days": [{"day": "2026-12-23", "total": 2, "byStatus": {"APPROVED": 1, "UNDER_REVIEW": 1}}],
}


class CountingStatsClient:
    def __init__(self) -> None:
        self.calls = []

    async def request(self, method, url, params=None, content=b"", headers=None):
        self.calls.append(str(url))
        if str(url).endswith("/policies/stats"):
            return httpx.Response(200, json=POLICY_STATS)
        if str(url).endswith("/claims/stats"):
            return httpx.Response(200, json=CLAIM_STATS)
        return httpx.Response(404, json={"detail": "not found"})

    async def aclose(self) -> None:
        pass


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("REDIS_ENABLED", "false")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    get_settings.cache_clear()
    fake_redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
    with TestClient(app, raise_server_exceptions=False) as c:
        app.state.redis = fake_redis
        yield c
    get_settings.cache_clear()


def _login(client: TestClient, username: str, password: str, ip: str):
    return client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
        headers={"X-Forwarded-For": ip},
    )


def test_dashboard_kpis_requires_admin_or_adjuster(client):
    assert client.get("/api/v1/dashboard/kpis").status_code == 401

    assert _login(client, "jean", "jean123", "10.1.0.1").status_code == 200
    r_403 = client.get("/api/v1/dashboard/kpis")
    assert r_403.status_code == 403
    assert r_403.headers["content-type"].startswith(PROBLEM_JSON)


def test_dashboard_kpis_aggregates_parallel_stats_and_caches_in_redis(client):
    upstream = CountingStatsClient()
    app.state.http_client = upstream

    assert _login(client, "claire", "claire123", "10.1.0.2").status_code == 200

    # First call hits both /policies/stats and /claims/stats
    r1 = client.get("/api/v1/dashboard/kpis")
    assert r1.status_code == 200
    body = r1.json()
    assert body["lossRatio"] == 0.75
    assert body["policies"]["premiumsTotal"] == 2000.0
    assert body["claims"]["approvedTotal"] == 1500.0
    assert body["claims"]["stpRate"] == 0.2
    assert len(upstream.calls) == 2

    # Second call within 30s is served from Redis cache (0 extra upstream calls)
    r2 = client.get("/api/v1/dashboard/kpis")
    assert r2.status_code == 200
    assert r2.json() == body
    assert len(upstream.calls) == 2


def test_public_openapi_endpoint_returns_typed_contract(client):
    resp = client.get("/api/v1/openapi.json")
    assert resp.status_code == 200
    spec = resp.json()
    assert "/api/v1/dashboard/kpis" in spec["paths"]
    assert "/api/v1/claims" in spec["paths"]
    assert "/api/v1/policies" in spec["paths"]
    assert "DashboardKpisResponse" in spec["components"]["schemas"]
