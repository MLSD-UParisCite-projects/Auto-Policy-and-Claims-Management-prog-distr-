from dataclasses import dataclass, field
from typing import Any, Dict, List, Literal, Optional

TriageAction = Literal["auto_reject", "auto_approve", "auto_review"]
ClaimPriority = Literal["NORMAL", "HIGH"]

STP_MAX_FRAUD_SCORE = 0.3
STP_MAX_PAYABLE_EUR = 500.0
HIGH_PRIORITY_FRAUD_SCORE = 0.7


@dataclass(frozen=True)
class AssessmentSnapshot:
    assessment_id: str
    severity: str
    cost_min: float = 0.0
    cost_max: float = 0.0
    ai_consistent: bool = False
    needs_human_review: bool = True
    fraud_score: Optional[float] = None
    fraud_level: Optional[str] = None
    reasons: List[str] = field(default_factory=list)
    summary: str = ""

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "AssessmentSnapshot":
        fraud_raw = data.get("fraudScore", data.get("fraud_score"))
        return cls(
            assessment_id=str(data.get("assessmentId") or data.get("assessment_id") or ""),
            severity=str(data.get("severity") or "moderate").lower(),
            cost_min=float(data.get("costMin", data.get("cost_min", 0.0)) or 0.0),
            cost_max=float(data.get("costMax", data.get("cost_max", 0.0)) or 0.0),
            ai_consistent=bool(data.get("aiConsistent", data.get("ai_consistent", False))),
            needs_human_review=bool(data.get("needsHumanReview", data.get("needs_human_review", True))),
            fraud_score=float(fraud_raw) if fraud_raw is not None else None,
            fraud_level=data.get("fraudLevel") or data.get("fraud_level"),
            reasons=list(data.get("reasons") or []),
            summary=str(data.get("summary") or ""),
        )


@dataclass(frozen=True)
class TriageOutcome:
    action: TriageAction
    priority: ClaimPriority
    approved_amount: float
    rule: str
    reason: str


def triage_claim(
    *,
    covered: bool,
    coverage_reasons: List[str],
    payable_amount: float,
    assessment: Optional[AssessmentSnapshot] = None,
    assessment_unavailable: bool = False,
) -> TriageOutcome:
    """
    Règles déterministes et explicables de triage des sinistres (Step 19) :
    1. Couverture KO -> REJECTED automatique.
    2. fraudScore < 0.3 ET payableAmount <= 500 € ET severity != 'severe'
       ET aiConsistent == True ET needsHumanReview == False
       -> APPROVED automatique (Straight-Through Processing / STP).
    3. Sinon -> UNDER_REVIEW ; priorité HIGH si fraudScore >= 0.7 ou severity == 'severe', sinon NORMAL.
    """
    if not covered:
        detail = coverage_reasons[0] if coverage_reasons else "La police ne couvre pas ce sinistre."
        return TriageOutcome(
            action="auto_reject",
            priority="NORMAL",
            approved_amount=0.0,
            rule="coverage_not_covered",
            reason=f"[rule:coverage_not_covered] {detail}",
        )

    amount = round(max(0.0, payable_amount), 2)

    if assessment_unavailable:
        return TriageOutcome(
            action="auto_review",
            priority="NORMAL",
            approved_amount=amount,
            rule="assessment_unavailable_fallback",
            reason=(
                "[rule:assessment_unavailable_fallback] Service d'évaluation IA indisponible : revue humaine standard."
            ),
        )

    if (
        assessment is not None
        and assessment.fraud_score is not None
        and assessment.fraud_score < STP_MAX_FRAUD_SCORE
        and amount <= STP_MAX_PAYABLE_EUR
        and assessment.severity != "severe"
        and assessment.ai_consistent is True
        and assessment.needs_human_review is False
    ):
        return TriageOutcome(
            action="auto_approve",
            priority="NORMAL",
            approved_amount=amount,
            rule="stp_auto_approve",
            reason=(
                f"[rule:stp_auto_approve] Approbation automatique STP : "
                f"fraudScore={assessment.fraud_score:.2f} < {STP_MAX_FRAUD_SCORE}, "
                f"payableAmount={amount:.2f} € <= {STP_MAX_PAYABLE_EUR:.0f} €, "
                f"aiConsistent=true, needsHumanReview=false."
            ),
        )

    if assessment is not None:
        high_triggers: List[str] = []
        if assessment.fraud_score is not None and assessment.fraud_score >= HIGH_PRIORITY_FRAUD_SCORE:
            high_triggers.append(f"fraudScore={assessment.fraud_score:.2f} >= {HIGH_PRIORITY_FRAUD_SCORE}")
        if assessment.severity == "severe":
            high_triggers.append("severity=severe")
        if high_triggers:
            triggers_text = ", ".join(high_triggers)
            return TriageOutcome(
                action="auto_review",
                priority="HIGH",
                approved_amount=amount,
                rule="high_priority_review",
                reason=f"[rule:high_priority_review] Revue humaine prioritaire ({triggers_text}).",
            )

    return TriageOutcome(
        action="auto_review",
        priority="NORMAL",
        approved_amount=amount,
        rule="standard_review",
        reason="[rule:standard_review] Critères STP non réunis : dossier transmis en revue humaine standard.",
    )
