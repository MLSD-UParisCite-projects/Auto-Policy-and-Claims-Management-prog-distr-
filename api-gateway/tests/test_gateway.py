import httpx
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

import main


def test_gateway_health_when_policy_service_down(monkeypatch):
    class DownClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url):
            raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.httpx, "AsyncClient", DownClient)
    with TestClient(main.app) as client:
        resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["gateway"] == "UP"
    assert body["routes"]["policy-service"]["status"] == "DOWN"


def test_gateway_forwards_policies_and_claims(monkeypatch):
    captured = []

    async def fake_forward(target_base_url, path, request):
        captured.append((request.method, target_base_url, path))
        return JSONResponse(status_code=200, content={"forwarded": path})

    monkeypatch.setattr(main, "forward_request", fake_forward)
    with TestClient(main.app) as client:
        r_pol = client.get("/policies/POL-2026-001")
        r_clm = client.get("/claims/CLM-2026-001")

    assert r_pol.status_code == 200
    assert r_clm.status_code == 200
    assert captured == [
        ("GET", main.POLICY_SERVICE_URL, "/policies/POL-2026-001"),
        ("GET", main.CLAIM_SERVICE_URL, "/claims/CLM-2026-001"),
    ]
