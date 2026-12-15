from dataclasses import dataclass
from datetime import date, datetime
from typing import Dict, Optional

from schemas import DamageAssessment

FEATURES = (
    "claimedToCoverageRatio",
    "daysSincePolicyStart",
    "reportingDelayDays",
    "claimsLast12Months",
    "aiCostToClaimedRatio",
    "aiInconsistencyCount",
    "declarationHour",
)
NEUTRAL_AI_RATIO = 1.0


@dataclass(frozen=True)
class ClaimContext:
    policy_id: str
    claimed_amount: float
    coverage_limit: float
    policy_start: date
    incident_date: date
    declared_at: datetime
    claims_last_12_months: int = 0


def ai_is_usable(assessment: Optional[DamageAssessment], fallback_reason: Optional[str]) -> bool:
    return (
        assessment is not None
        and fallback_reason is None
        and assessment.is_vehicle_photo
        and assessment.estimated_cost_max_eur > 0
    )


def build_features(context: ClaimContext, assessment: DamageAssessment, ai_usable: bool) -> Dict[str, float]:
    ratio = context.claimed_amount / context.coverage_limit if context.coverage_limit > 0 else 1.0
    if ai_usable and context.claimed_amount > 0:
        ai_mid = (assessment.estimated_cost_min_eur + assessment.estimated_cost_max_eur) / 2
        ai_ratio = ai_mid / context.claimed_amount
        inconsistencies = len(assessment.inconsistencies) or (0 if assessment.consistent_with_description else 1)
    else:
        ai_ratio, inconsistencies = NEUTRAL_AI_RATIO, 0
    return {
        "claimedToCoverageRatio": round(ratio, 4),
        "daysSincePolicyStart": float((context.incident_date - context.policy_start).days),
        "reportingDelayDays": float((context.declared_at.date() - context.incident_date).days),
        "claimsLast12Months": float(context.claims_last_12_months),
        "aiCostToClaimedRatio": round(ai_ratio, 4),
        "aiInconsistencyCount": float(inconsistencies),
        "declarationHour": float(context.declared_at.hour),
    }
