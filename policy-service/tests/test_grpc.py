import asyncio

import grpc
import pytest
from grpc_health.v1 import health_pb2, health_pb2_grpc
from policy.v1 import policy_pb2, policy_pb2_grpc
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import PolicyRow
from grpc_api.server import SERVICE_NAME, start_grpc_server


@pytest.fixture
def call(engine):
    def run(scenario):
        async def main():
            server, port = await start_grpc_server(lambda: AsyncSession(engine, expire_on_commit=False), 0)
            try:
                async with grpc.aio.insecure_channel(f"localhost:{port}") as channel:
                    return await scenario(channel)
            finally:
                await server.stop(None)

        return asyncio.run(main())

    return run


def stub(channel):
    return policy_pb2_grpc.PolicyServiceStub(channel)


def check(call, **kwargs):
    return call(lambda ch: stub(ch).CheckCoverage(policy_pb2.CheckCoverageRequest(**kwargs), timeout=2))


def error_code(call, scenario):
    async def wrapped(channel):
        with pytest.raises(grpc.aio.AioRpcError) as exc:
            await scenario(channel)
        return exc.value.code()

    return call(wrapped)


def test_get_policy(call):
    response = call(lambda ch: stub(ch).GetPolicy(policy_pb2.GetPolicyRequest(policy_id="POL-2026-001"), timeout=2))
    policy = response.policy
    assert policy.client_name == "Jean Dupont"
    assert policy.status == policy_pb2.POLICY_STATUS_ACTIVE
    assert policy.coverage_type == policy_pb2.COVERAGE_TYPE_TOUS_RISQUES
    assert policy.start_date == "2026-01-01"
    assert policy.end_date == "2026-12-31"
    assert policy.bonus_malus == pytest.approx(0.85)


def test_get_policy_without_optional_fields(call):
    policy = call(
        lambda ch: stub(ch).GetPolicy(policy_pb2.GetPolicyRequest(policy_id="POL-2026-002"), timeout=2)
    ).policy
    assert policy.coverage_type == policy_pb2.COVERAGE_TYPE_UNSPECIFIED
    assert policy.start_date == ""
    assert policy.license_plate == ""


def test_get_unknown_policy(call):
    code = error_code(call, lambda ch: stub(ch).GetPolicy(policy_pb2.GetPolicyRequest(policy_id="NOPE"), timeout=2))
    assert code == grpc.StatusCode.NOT_FOUND


def test_covered_claim_pays_minus_deductible(call):
    response = check(call, policy_id="POL-2026-001", incident_date="2026-06-15", claimed_amount=1300)
    assert response.covered
    assert list(response.reasons) == []
    assert response.payable_amount == 1000
    assert response.client_id == "CLI-001"
    assert response.coverage_type == policy_pb2.COVERAGE_TYPE_TOUS_RISQUES


def test_payout_is_capped_by_limit(call):
    response = check(call, policy_id="POL-2026-001", incident_date="2026-06-15", claimed_amount=90000)
    assert response.payable_amount == 25000


def test_expired_policy_is_not_covered(call):
    response = check(call, policy_id="POL-2026-001", incident_date="2027-01-02", claimed_amount=1300)
    assert not response.covered
    assert response.payable_amount == 0
    assert "expiré" in response.reasons[0]


def test_suspended_policy_is_not_covered(call, engine):
    async def suspend():
        async with AsyncSession(engine) as session:
            row = await session.get(PolicyRow, "POL-2026-001")
            row.status = "SUSPENDED"
            await session.commit()

    asyncio.run(suspend())
    response = check(call, policy_id="POL-2026-001", incident_date="2026-06-15", claimed_amount=1300)
    assert not response.covered
    assert response.payable_amount == 0
    assert "SUSPENDED" in response.reasons[0]


@pytest.mark.parametrize(
    "kwargs",
    [
        {"policy_id": "", "incident_date": "2026-06-15"},
        {"policy_id": "POL\x00", "incident_date": "2026-06-15"},
        {"policy_id": "P" * 65, "incident_date": "2026-06-15"},
        {"policy_id": "POL-2026-001", "incident_date": "15/06/2026"},
        {"policy_id": "POL-2026-001", "incident_date": "2026-06-15", "claimed_amount": -1},
        {"policy_id": "POL-2026-001", "incident_date": "2026-06-15", "claimed_amount": float("nan")},
    ],
)
def test_invalid_arguments(call, kwargs):
    code = error_code(call, lambda ch: stub(ch).CheckCoverage(policy_pb2.CheckCoverageRequest(**kwargs), timeout=2))
    assert code == grpc.StatusCode.INVALID_ARGUMENT


def test_check_unknown_policy(call):
    code = error_code(
        call,
        lambda ch: stub(ch).CheckCoverage(
            policy_pb2.CheckCoverageRequest(policy_id="NOPE", incident_date="2026-06-15"), timeout=2
        ),
    )
    assert code == grpc.StatusCode.NOT_FOUND


@pytest.mark.parametrize("service", ["", SERVICE_NAME])
def test_health_is_serving(call, service):
    response = call(
        lambda ch: health_pb2_grpc.HealthStub(ch).Check(health_pb2.HealthCheckRequest(service=service), timeout=2)
    )
    assert response.status == health_pb2.HealthCheckResponse.SERVING
