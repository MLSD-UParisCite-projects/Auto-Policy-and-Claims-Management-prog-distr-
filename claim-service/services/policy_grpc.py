from dataclasses import dataclass, field
from datetime import date
from typing import Any, Dict, List, Optional

import grpc
from fastapi import Request, status
from policy.v1 import policy_pb2, policy_pb2_grpc

from core.errors import ProblemError
from domain.state_machine import ClaimEvent, apply_system_transition


@dataclass(frozen=True)
class CoverageDecision:
    covered: bool
    reasons: List[str] = field(default_factory=list)
    payable_amount: float = 0.0
    deductible: float = 0.0
    coverage_limit: float = 0.0
    client_id: Optional[str] = None
    coverage_type: Optional[str] = None


def _enum_name(enum_cls: Any, value: int, prefix: str) -> Optional[str]:
    name = enum_cls.Name(value)
    if name.endswith("_UNSPECIFIED"):
        return None
    return name.removeprefix(prefix)


class PolicyGrpcClient:
    """Client gRPC asynchrone partagé (channel unique créé dans lifespan) vers policy-service."""

    def __init__(self, target: str, timeout: float = 2.0) -> None:
        self.target = target
        self.timeout = timeout
        self.channel = grpc.aio.insecure_channel(target)
        self.stub = policy_pb2_grpc.PolicyServiceStub(self.channel)

    async def check_coverage(
        self,
        policy_id: str,
        incident_date: date,
        claimed_amount: float,
    ) -> CoverageDecision:
        request = policy_pb2.CheckCoverageRequest(
            policy_id=policy_id,
            incident_date=incident_date.isoformat(),
            claimed_amount=claimed_amount,
        )
        try:
            resp = await self.stub.CheckCoverage(request, timeout=self.timeout)
        except grpc.aio.AioRpcError as exc:
            self._raise_for_rpc_error(exc, policy_id)

        return CoverageDecision(
            covered=resp.covered,
            reasons=list(resp.reasons),
            payable_amount=round(float(resp.payable_amount), 2),
            deductible=float(resp.deductible),
            coverage_limit=float(resp.coverage_limit),
            client_id=resp.client_id or None,
            coverage_type=_enum_name(policy_pb2.CoverageType, resp.coverage_type, "COVERAGE_TYPE_"),
        )

    async def get_policy(self, policy_id: str) -> Optional[Dict[str, Any]]:
        request = policy_pb2.GetPolicyRequest(policy_id=policy_id)
        try:
            resp = await self.stub.GetPolicy(request, timeout=self.timeout)
        except grpc.aio.AioRpcError as exc:
            if exc.code() == grpc.StatusCode.NOT_FOUND:
                return None
            self._raise_for_rpc_error(exc, policy_id)

        p = resp.policy
        return {
            "policyId": p.policy_id,
            "clientId": p.client_id or None,
            "clientName": p.client_name or None,
            "vehicleModel": p.vehicle_model or None,
            "licensePlate": p.license_plate or None,
            "status": _enum_name(policy_pb2.PolicyStatus, p.status, "POLICY_STATUS_"),
            "coverageType": _enum_name(policy_pb2.CoverageType, p.coverage_type, "COVERAGE_TYPE_"),
            "coverageLimit": p.coverage_limit,
            "deductible": p.deductible,
            "startDate": p.start_date or None,
            "endDate": p.end_date or None,
            "bonusMalus": p.bonus_malus,
            "premiumAmount": p.premium_amount,
        }

    def _raise_for_rpc_error(self, exc: grpc.aio.AioRpcError, policy_id: str) -> None:
        code = exc.code()
        details = exc.details() or str(code.name)
        if code == grpc.StatusCode.NOT_FOUND:
            raise ProblemError(
                status.HTTP_404_NOT_FOUND,
                "policy-not-found",
                f"La police '{policy_id}' n'existe pas dans policy-service.",
            ) from exc
        if code == grpc.StatusCode.INVALID_ARGUMENT:
            raise ProblemError(
                422,
                "invalid-coverage-request",
                f"Requête de vérification invalide pour la police '{policy_id}' : {details}",
            ) from exc
        raise ProblemError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "policy-service-unavailable",
            f"Le microservice policy-service ({self.target}) est indisponible ({code.name}) : {details}",
        ) from exc

    async def close(self) -> None:
        await self.channel.close()


def get_policy_client(request: Request) -> PolicyGrpcClient:
    return request.app.state.policy_client


def apply_coverage_decision(claim: Any, decision: CoverageDecision) -> ClaimEvent:
    """Fait évoluer le sinistre selon la décision CheckCoverage renvoyée par policy-service."""
    if not decision.covered:
        reason = (
            decision.reasons[0] if decision.reasons else f"La police '{claim.policy_id}' ne couvre pas ce sinistre."
        )
        return apply_system_transition(claim, "auto_reject", reason=reason)

    claim.approved_amount = round(decision.payable_amount, 2)
    return apply_system_transition(
        claim,
        "auto_review",
        reason="Garantie vérifiée via gRPC ; dossier transmis à l'instruction.",
    )
