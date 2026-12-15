import logging
from dataclasses import dataclass
from datetime import date
from typing import Optional

import grpc
from policy.v1 import policy_pb2, policy_pb2_grpc

logger = logging.getLogger("assessment-service")


class PolicyNotFoundError(Exception):
    pass


@dataclass(frozen=True)
class PolicyInfo:
    policy_id: str
    client_id: str
    status: str
    coverage_limit: float
    start_date: date


class PolicyClient:
    def __init__(self, target: str, timeout: float = 2.0) -> None:
        self.channel = grpc.aio.insecure_channel(target)
        self.stub = policy_pb2_grpc.PolicyServiceStub(self.channel)
        self.timeout = timeout

    async def get_policy(self, policy_id: str) -> Optional[PolicyInfo]:
        try:
            response = await self.stub.GetPolicy(policy_pb2.GetPolicyRequest(policy_id=policy_id), timeout=self.timeout)
        except grpc.aio.AioRpcError as exc:
            if exc.code() in (grpc.StatusCode.NOT_FOUND, grpc.StatusCode.INVALID_ARGUMENT):
                raise PolicyNotFoundError(policy_id) from exc
            logger.warning("policy-service unavailable", extra={"code": exc.code().name, "policy_id": policy_id})
            return None
        policy = response.policy
        try:
            start = date.fromisoformat(policy.start_date)
        except ValueError:
            logger.warning("policy has no valid start date", extra={"policy_id": policy_id})
            return None
        return PolicyInfo(
            policy_id=policy.policy_id,
            client_id=policy.client_id,
            status=policy_pb2.PolicyStatus.Name(policy.status).removeprefix("POLICY_STATUS_"),
            coverage_limit=policy.coverage_limit,
            start_date=start,
        )

    async def close(self) -> None:
        await self.channel.close()
