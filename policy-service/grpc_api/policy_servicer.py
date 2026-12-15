import math
from datetime import date
from typing import Optional

import grpc
from policy.v1 import policy_pb2, policy_pb2_grpc

from db.models import PolicyRow
from db.repository import PolicyRepository
from db.session import SessionFactory
from domain.coverage import coverage_reasons, is_valid_identifier, payable_amount


def _status(value: Optional[str]) -> int:
    return policy_pb2.PolicyStatus.Value(f"POLICY_STATUS_{value}") if value in {"ACTIVE", "SUSPENDED", "EXPIRED"} else 0


def _coverage_type(value: Optional[str]) -> int:
    return policy_pb2.CoverageType.Value(f"COVERAGE_TYPE_{value}") if value in {"TIERS", "TOUS_RISQUES"} else 0


def to_message(row: PolicyRow) -> policy_pb2.Policy:
    return policy_pb2.Policy(
        policy_id=row.policy_id,
        client_id=row.client_id or "",
        client_name=row.client_name,
        vehicle_model=row.vehicle_model,
        license_plate=row.license_plate or "",
        status=_status(row.status),
        coverage_type=_coverage_type(row.coverage_type),
        coverage_limit=row.coverage_limit,
        deductible=row.deductible,
        start_date=row.start_date.isoformat() if row.start_date else "",
        end_date=row.end_date.isoformat() if row.end_date else "",
        bonus_malus=row.bonus_malus,
        premium_amount=row.premium_amount,
    )


class PolicyServicer(policy_pb2_grpc.PolicyServiceServicer):
    def __init__(self, session_factory: SessionFactory):
        self._session_factory = session_factory

    async def _load(self, policy_id: str, context: grpc.aio.ServicerContext) -> PolicyRow:
        if not is_valid_identifier(policy_id):
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "policy_id est obligatoire (64 caractères max).")
        async with self._session_factory() as session:
            row = await PolicyRepository(session).get(policy_id)
        if row is None:
            await context.abort(grpc.StatusCode.NOT_FOUND, f"La police '{policy_id}' n'existe pas.")
        return row

    async def GetPolicy(self, request, context):
        row = await self._load(request.policy_id, context)
        return policy_pb2.GetPolicyResponse(policy=to_message(row))

    async def CheckCoverage(self, request, context):
        if not math.isfinite(request.claimed_amount) or request.claimed_amount < 0:
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "claimed_amount doit être un nombre positif.")
        try:
            incident = date.fromisoformat(request.incident_date) if request.incident_date else date.today()
        except ValueError:
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "incident_date doit être au format AAAA-MM-JJ.")
        row = await self._load(request.policy_id, context)
        reasons = coverage_reasons(row, incident)
        return policy_pb2.CheckCoverageResponse(
            covered=not reasons,
            reasons=reasons,
            payable_amount=0.0
            if reasons
            else payable_amount(request.claimed_amount, row.deductible, row.coverage_limit),
            deductible=row.deductible,
            coverage_limit=row.coverage_limit,
            client_id=row.client_id or "",
            coverage_type=_coverage_type(row.coverage_type),
        )
