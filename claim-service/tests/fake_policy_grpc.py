import asyncio
from typing import Tuple

import grpc
from policy.v1 import policy_pb2, policy_pb2_grpc


class FakePolicyServiceServicer(policy_pb2_grpc.PolicyServiceServicer):
    """Faux serveur gRPC PolicyService utilisé pour les tests d'intégration de claim-service."""

    async def GetPolicy(self, request, context):
        if request.policy_id == "POL-2026-001":
            return policy_pb2.GetPolicyResponse(
                policy=policy_pb2.Policy(
                    policy_id="POL-2026-001",
                    client_id="CLI-001",
                    client_name="Jean Dupont",
                    vehicle_model="Peugeot 208",
                    license_plate="AB-123-CD",
                    status=policy_pb2.POLICY_STATUS_ACTIVE,
                    coverage_type=policy_pb2.COVERAGE_TYPE_TOUS_RISQUES,
                    coverage_limit=25000.0,
                    deductible=300.0,
                    start_date="2026-01-01",
                    end_date="2026-12-31",
                    bonus_malus=0.85,
                    premium_amount=550.0,
                )
            )
        await context.abort(grpc.StatusCode.NOT_FOUND, f"Policy '{request.policy_id}' not found")

    async def CheckCoverage(self, request, context):
        if request.policy_id == "POL-SLOW":
            await asyncio.sleep(1.5)
            return policy_pb2.CheckCoverageResponse(covered=True, payable_amount=100.0, client_id="CLI-SLOW")

        if request.policy_id == "POL-2026-001":
            deductible = 300.0
            limit = 25000.0
            payable = min(max(0.0, request.claimed_amount - deductible), limit)
            return policy_pb2.CheckCoverageResponse(
                covered=True,
                reasons=[],
                payable_amount=payable,
                deductible=deductible,
                coverage_limit=limit,
                client_id="CLI-001",
                coverage_type=policy_pb2.COVERAGE_TYPE_TOUS_RISQUES,
            )

        if request.policy_id == "POL-2026-002":
            return policy_pb2.CheckCoverageResponse(
                covered=False,
                reasons=["La police 'POL-2026-002' est SUSPENDED."],
                payable_amount=0.0,
                deductible=300.0,
                coverage_limit=25000.0,
                client_id="CLI-002",
                coverage_type=policy_pb2.COVERAGE_TYPE_TIERS,
            )

        await context.abort(grpc.StatusCode.NOT_FOUND, f"Policy '{request.policy_id}' not found")


async def start_fake_policy_server(port: int = 0) -> Tuple[grpc.aio.Server, int]:
    server = grpc.aio.server()
    policy_pb2_grpc.add_PolicyServiceServicer_to_server(FakePolicyServiceServicer(), server)
    bound_port = server.add_insecure_port(f"127.0.0.1:{port}")
    await server.start()
    return server, bound_port


async def _serve_forever() -> None:
    server, bound_port = await start_fake_policy_server(port=50051)
    print(f"fake_policy_grpc listening on 127.0.0.1:{bound_port}", flush=True)
    await server.wait_for_termination()


if __name__ == "__main__":
    asyncio.run(_serve_forever())
