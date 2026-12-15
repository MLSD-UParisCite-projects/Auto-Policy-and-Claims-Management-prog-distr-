import asyncio

import grpc
import pytest
from policy.v1 import policy_pb2, policy_pb2_grpc

from clients.policy_client import PolicyClient, PolicyNotFoundError

POLICIES = {
    "POL-1": policy_pb2.Policy(
        policy_id="POL-1",
        client_id="CLI-1",
        status=policy_pb2.POLICY_STATUS_ACTIVE,
        coverage_limit=15000,
        start_date="2024-01-10",
    ),
    "POL-NODATE": policy_pb2.Policy(policy_id="POL-NODATE", start_date=""),
}


class FakePolicyService(policy_pb2_grpc.PolicyServiceServicer):
    async def GetPolicy(self, request, context):
        if request.policy_id == "BAD":
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "bad id")
        if request.policy_id == "SLOW":
            await asyncio.sleep(1)
        if request.policy_id not in POLICIES:
            await context.abort(grpc.StatusCode.NOT_FOUND, "missing")
        return policy_pb2.GetPolicyResponse(policy=POLICIES[request.policy_id])


async def with_server(check):
    server = grpc.aio.server()
    policy_pb2_grpc.add_PolicyServiceServicer_to_server(FakePolicyService(), server)
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    client = PolicyClient(f"127.0.0.1:{port}", timeout=0.3)
    try:
        return await check(client)
    finally:
        await client.close()
        await server.stop(None)


def test_get_policy_returns_info():
    info = asyncio.run(with_server(lambda c: c.get_policy("POL-1")))
    assert (info.policy_id, info.client_id, info.status, info.coverage_limit) == ("POL-1", "CLI-1", "ACTIVE", 15000)
    assert info.start_date.isoformat() == "2024-01-10"


@pytest.mark.parametrize("policy_id", ["UNKNOWN", "BAD"])
def test_unknown_policy_raises(policy_id):
    with pytest.raises(PolicyNotFoundError):
        asyncio.run(with_server(lambda c: c.get_policy(policy_id)))


def test_timeout_returns_none():
    assert asyncio.run(with_server(lambda c: c.get_policy("SLOW"))) is None


def test_policy_without_start_date_returns_none():
    assert asyncio.run(with_server(lambda c: c.get_policy("POL-NODATE"))) is None


def test_unreachable_service_returns_none():
    async def check():
        client = PolicyClient("127.0.0.1:1", timeout=0.5)
        try:
            return await client.get_policy("POL-1")
        finally:
            await client.close()

    assert asyncio.run(check()) is None
