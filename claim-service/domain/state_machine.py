from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, Optional, Set, Tuple

from core.errors import ProblemError
from schemas.claim_schema import ClaimStatus

TRANSITIONS: Dict[Tuple[ClaimStatus, str], ClaimStatus] = {
    (ClaimStatus.UNDER_REVIEW, "approve"): ClaimStatus.APPROVED,
    (ClaimStatus.UNDER_REVIEW, "reject"): ClaimStatus.REJECTED,
    (ClaimStatus.UNDER_REVIEW, "request_info"): ClaimStatus.INFO_REQUESTED,
    (ClaimStatus.INFO_REQUESTED, "provide_info"): ClaimStatus.UNDER_REVIEW,
    (ClaimStatus.APPROVED, "mark_paid"): ClaimStatus.PAID,
}

ALLOWED_ROLES: Dict[str, Set[str]] = {
    "approve": {"adjuster"},
    "reject": {"adjuster"},
    "request_info": {"adjuster"},
    "provide_info": {"customer"},
    "mark_paid": {"admin"},
}

SYSTEM_TRANSITIONS: Dict[Tuple[Optional[ClaimStatus], str], ClaimStatus] = {
    (None, "submit"): ClaimStatus.SUBMITTED,
    (ClaimStatus.SUBMITTED, "auto_reject"): ClaimStatus.REJECTED,
    (ClaimStatus.SUBMITTED, "auto_approve"): ClaimStatus.APPROVED,
    (ClaimStatus.SUBMITTED, "auto_review"): ClaimStatus.UNDER_REVIEW,
}


@dataclass
class ClaimEvent:
    at: datetime
    actor: str
    from_status: Optional[ClaimStatus]
    to_status: ClaimStatus
    action: str
    reason: Optional[str] = None


def apply(
    claim,
    action: str,
    actor_role: Optional[str],
    reason: Optional[str] = None,
    actor: Optional[str] = None,
) -> ClaimEvent:
    """Applique une transition métier contrôlée sur un sinistre et enregistre l'événement dans timeline."""
    allowed_roles = ALLOWED_ROLES.get(action)
    if allowed_roles is None:
        raise ProblemError(
            409,
            "invalid-transition",
            f"Action de transition inconnue : '{action}'.",
        )

    normalized_role = (actor_role or "").strip().lower()
    if normalized_role not in allowed_roles:
        raise ProblemError(
            403,
            "forbidden-transition",
            f"Le rôle '{actor_role or 'anonyme'}' n'est pas autorisé à effectuer l'action '{action}'.",
        )

    current = ClaimStatus(claim.status)
    target = TRANSITIONS.get((current, action))
    if target is None:
        raise ProblemError(
            409,
            "invalid-transition",
            f"Transition '{action}' impossible depuis le statut '{current.value}'.",
        )

    cleaned_reason = reason.strip() if reason is not None else None
    if action == "reject" and not cleaned_reason:
        raise ProblemError(
            422,
            "rejection-reason-required",
            "Un motif ('reason') est obligatoire pour rejeter un sinistre.",
        )

    claim.status = target.value
    if action == "reject":
        claim.rejection_reason = cleaned_reason
        claim.approved_amount = 0.0

    event = ClaimEvent(
        at=datetime.now(timezone.utc),
        actor=actor or normalized_role,
        from_status=current,
        to_status=target,
        action=action,
        reason=cleaned_reason,
    )
    if isinstance(getattr(claim, "timeline", None), list):
        claim.timeline.append(event)
    return event


def apply_system_transition(
    claim,
    action: str,
    reason: Optional[str] = None,
    actor: str = "system",
) -> ClaimEvent:
    """Applique une transition automatique (soumission initiale ou évaluation/triage automatique)."""
    current = ClaimStatus(claim.status) if claim.status is not None and action != "submit" else None
    target = SYSTEM_TRANSITIONS.get((current, action))
    if target is None:
        current_label = current.value if current is not None else "NONE"
        raise ProblemError(
            409,
            "invalid-transition",
            f"Transition système '{action}' impossible depuis le statut '{current_label}'.",
        )

    claim.status = target.value
    if target == ClaimStatus.REJECTED:
        claim.rejection_reason = reason
        claim.approved_amount = 0.0
    elif target in (ClaimStatus.UNDER_REVIEW, ClaimStatus.APPROVED):
        claim.rejection_reason = None

    event = ClaimEvent(
        at=datetime.now(timezone.utc),
        actor=actor,
        from_status=current,
        to_status=target,
        action=action,
        reason=reason,
    )
    if isinstance(getattr(claim, "timeline", None), list):
        claim.timeline.append(event)
    return event


def apply_legacy_status(
    claim,
    target: ClaimStatus,
    reason: Optional[str] = None,
    actor: str = "legacy-patch",
) -> ClaimEvent:
    """Transition de compatibilité temporaire pour l'endpoint déprécié PATCH /claims/{id}/status."""
    current = ClaimStatus(claim.status)
    claim.status = target.value
    if reason is not None:
        claim.rejection_reason = reason
    event = ClaimEvent(
        at=datetime.now(timezone.utc),
        actor=actor,
        from_status=current,
        to_status=target,
        action="legacy_status_update",
        reason=reason,
    )
    if isinstance(getattr(claim, "timeline", None), list):
        claim.timeline.append(event)
    return event
