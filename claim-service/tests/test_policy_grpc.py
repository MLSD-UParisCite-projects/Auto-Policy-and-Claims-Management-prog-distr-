import asyncio
import uuid
from datetime import date

import httpx
from sqlmodel.ext.asyncio.session import AsyncSession

from core.errors import PROBLEM_JSON
from db.session import get_session
from main import app
from services.assessment_client import get_assessment_client
from services.policy_grpc import PolicyGrpcClient, get_policy_client
from tests.conftest import StubAssessmentClient
from tests.fake_policy_grpc import start_fake_policy_server


def _payload(**overrides):
    data = {
        "policyId": "POL-2026-001",
        "incidentDate": date.today().isoformat(),
        "description": "Choc avant droit sur un rond-point avec dégâts pare-chocs.",
        "claimedAmount": 1500.0,
        "atFault": False,
    }
    data.update(overrides)
    return data


def _idem() -> dict[str, str]:
    return {"Idempotency-Key": str(uuid.uuid4())}


def test_grpc_check_coverage_covered_not_covered_not_found_and_details(engine):
    async def run():
        server, port = await start_fake_policy_server()
        grpc_client = PolicyGrpcClient(f"127.0.0.1:{port}", timeout=2.0)

        async def override_session():
            async with AsyncSession(engine, expire_on_commit=False) as session:
                yield session

        app.dependency_overrides[get_session] = override_session
        app.dependency_overrides[get_policy_client] = lambda: grpc_client
        app.dependency_overrides[get_assessment_client] = lambda: StubAssessmentClient()

        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
            ) as http:
                # 1. Covered policy -> 201 UNDER_REVIEW with deductible applied
                r_ok = await http.post("/claims", json=_payload(), headers=_idem())
                assert r_ok.status_code == 201
                body_ok = r_ok.json()
                assert body_ok["status"] == "UNDER_REVIEW"
                assert body_ok["approvedAmount"] == 1200.0
                assert body_ok["clientId"] == "CLI-001"

                # 2. Details endpoint fetches full policy via gRPC GetPolicy
                r_details = await http.get(f"/claims/{body_ok['claimId']}/details")
                assert r_details.status_code == 200
                assert r_details.json()["policy"]["policyId"] == "POL-2026-001"
                assert r_details.json()["policy"]["status"] == "ACTIVE"

                # 3. Not covered policy -> 201 REJECTED with reason from policy-service
                r_rej = await http.post("/claims", json=_payload(policyId="POL-2026-002"), headers=_idem())
                assert r_rej.status_code == 201
                body_rej = r_rej.json()
                assert body_rej["status"] == "REJECTED"
                assert body_rej["approvedAmount"] == 0.0
                assert "SUSPENDED" in body_rej["rejectionReason"]

                # 4. Unknown policy (gRPC NOT_FOUND) -> 404 problem+json
                r_404 = await http.post("/claims", json=_payload(policyId="POL-UNKNOWN"), headers=_idem())
                assert r_404.status_code == 404
                assert r_404.headers["content-type"].startswith(PROBLEM_JSON)
                assert r_404.json()["type"] == "https://autoinsure.dev/problems/policy-not-found"
        finally:
            app.dependency_overrides.clear()
            await grpc_client.close()
            await server.stop(grace=0)

    asyncio.run(run())


def test_grpc_deadline_exceeded_and_unavailable_return_503(engine):
    async def run():
        server, port = await start_fake_policy_server()

        async def override_session():
            async with AsyncSession(engine, expire_on_commit=False) as session:
                yield session

        app.dependency_overrides[get_session] = override_session

        # 1. Deadline exceeded (timeout 0.1s against POL-SLOW sleeping 1.5s) -> 503
        short_client = PolicyGrpcClient(f"127.0.0.1:{port}", timeout=0.1)
        app.dependency_overrides[get_policy_client] = lambda: short_client
        app.dependency_overrides[get_assessment_client] = lambda: StubAssessmentClient()
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
            ) as http:
                r_timeout = await http.post("/claims", json=_payload(policyId="POL-SLOW"), headers=_idem())
                assert r_timeout.status_code == 503
                assert r_timeout.headers["content-type"].startswith(PROBLEM_JSON)
                assert r_timeout.json()["type"] == "https://autoinsure.dev/problems/policy-service-unavailable"
        finally:
            await short_client.close()
            await server.stop(grace=0)

        # 2. Server stopped (UNAVAILABLE) -> 503
        dead_client = PolicyGrpcClient(f"127.0.0.1:{port}", timeout=1.0)
        app.dependency_overrides[get_policy_client] = lambda: dead_client
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
            ) as http:
                r_unavail = await http.post("/claims", json=_payload(), headers=_idem())
                assert r_unavail.status_code == 503
                assert r_unavail.headers["content-type"].startswith(PROBLEM_JSON)
                assert r_unavail.json()["type"] == "https://autoinsure.dev/problems/policy-service-unavailable"
        finally:
            app.dependency_overrides.clear()
            await dead_client.close()

    asyncio.run(run())
