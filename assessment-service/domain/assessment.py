import math
from typing import Iterable

from schemas import DamageAssessment, Severity

SEVERITY_ORDER = [Severity.MINOR, Severity.MODERATE, Severity.SEVERE]
REVIEW_CONFIDENCE = 0.7


def worst_severity(severities: Iterable[Severity]) -> Severity:
    ranks = [SEVERITY_ORDER.index(Severity(s)) for s in severities]
    return SEVERITY_ORDER[max(ranks)] if ranks else Severity.MINOR


def _amount(value: float) -> float:
    if not math.isfinite(value) or value < 0:
        return 0.0
    return round(value, 2)


def normalize(assessment: DamageAssessment) -> DamageAssessment:
    confidence = assessment.confidence if math.isfinite(assessment.confidence) else 0.0
    confidence = round(min(1.0, max(0.0, confidence)), 2)
    low, high = sorted((_amount(assessment.estimated_cost_min_eur), _amount(assessment.estimated_cost_max_eur)))
    needs_review = (
        assessment.needs_human_review
        or not assessment.is_vehicle_photo
        or not assessment.consistent_with_description
        or bool(assessment.inconsistencies)
        or confidence < REVIEW_CONFIDENCE
    )
    return assessment.model_copy(
        update={
            "confidence": confidence,
            "estimated_cost_min_eur": low,
            "estimated_cost_max_eur": high,
            "consistent_with_description": assessment.consistent_with_description and not assessment.inconsistencies,
            "needs_human_review": needs_review,
        }
    )


def needs_review_fallback() -> DamageAssessment:
    return DamageAssessment(
        is_vehicle_photo=True,
        damaged_parts=[],
        overall_severity=Severity.MINOR,
        estimated_cost_min_eur=0,
        estimated_cost_max_eur=0,
        consistent_with_description=True,
        inconsistencies=[],
        image_quality_issues=[],
        confidence=0,
        needs_human_review=True,
        summary="L'analyse automatique de vos photos n'a pas pu aboutir. Un expert va les examiner.",
    )
