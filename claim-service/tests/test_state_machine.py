from datetime import date

import pytest

from core.errors import ProblemError
from domain.state_machine import ALLOWED_ROLES, TRANSITIONS, apply, apply_system_transition
from models.claim import Claim
from schemas.claim_schema import ClaimStatus

ALL_STATUSES = list(ClaimStatus)
ALL_ACTIONS = list(ALLOWED_ROLES.keys())
ALL_ROLES = ["customer", "adjuster", "admin"]

ALLOWED_CASES = [
    (from_status, action, next(iter(ALLOWED_ROLES[action])), to_status)
    for (from_status, action), to_status in TRANSITIONS.items()
]

FORBIDDEN_CASES = [
    (st, action, next(iter(ALLOWED_ROLES[action])))
    for st in ALL_STATUSES
    for action in ALL_ACTIONS
    if (st, action) not in TRANSITIONS
]

WRONG_ROLE_CASES = [
    (from_status, action, role)
    for (from_status, action) in TRANSITIONS
    for role in ALL_ROLES
    if role not in ALLOWED_ROLES[action]
]


def _make_claim(status: ClaimStatus) -> Claim:
    return (
        Claim.builder()
        .claim_id("CLM-2026-999")
        .policy_id("POL-2026-001")
        .description("Test de transition de la machine à états.")
        .claimed_amount(1000.0)
        .approved_amount(700.0)
        .at_fault(False)
        .status(status.value)
        .incident_date(date(2026, 3, 1))
        .build()
    )


@pytest.mark.parametrize("from_status,action,role,expected_to", ALLOWED_CASES)
def test_allowed_transitions(from_status, action, role, expected_to):
    claim = _make_claim(from_status)
    reason = "Pièce justificative manquante." if action == "reject" else None

    event = apply(claim, action=action, actor_role=role, reason=reason, actor=f"{role}-user")

    assert claim.status == expected_to.value
    assert event.from_status == from_status
    assert event.to_status == expected_to
    assert event.action == action
    assert event.actor == f"{role}-user"
    assert claim.timeline[-1] == event
    if action == "reject":
        assert claim.rejection_reason == reason
        assert claim.approved_amount == 0.0


@pytest.mark.parametrize("from_status,action,role", FORBIDDEN_CASES)
def test_forbidden_transitions_return_409(from_status, action, role):
    claim = _make_claim(from_status)

    with pytest.raises(ProblemError) as exc_info:
        apply(claim, action=action, actor_role=role, reason="Motif de test")

    assert exc_info.value.status == 409
    assert exc_info.value.slug == "invalid-transition"
    assert claim.status == from_status.value
    assert claim.timeline == []


@pytest.mark.parametrize("from_status,action,wrong_role", WRONG_ROLE_CASES)
def test_wrong_role_returns_403(from_status, action, wrong_role):
    claim = _make_claim(from_status)

    with pytest.raises(ProblemError) as exc_info:
        apply(claim, action=action, actor_role=wrong_role, reason="Motif de test")

    assert exc_info.value.status == 403
    assert exc_info.value.slug == "forbidden-transition"
    assert claim.status == from_status.value
    assert claim.timeline == []


@pytest.mark.parametrize("bad_reason", [None, "", "   "])
def test_reject_without_reason_returns_422(bad_reason):
    claim = _make_claim(ClaimStatus.UNDER_REVIEW)

    with pytest.raises(ProblemError) as exc_info:
        apply(claim, action="reject", actor_role="adjuster", reason=bad_reason)

    assert exc_info.value.status == 422
    assert exc_info.value.slug == "rejection-reason-required"
    assert claim.status == ClaimStatus.UNDER_REVIEW.value
    assert claim.timeline == []


def test_unknown_action_returns_409():
    claim = _make_claim(ClaimStatus.UNDER_REVIEW)

    with pytest.raises(ProblemError) as exc_info:
        apply(claim, action="teleport", actor_role="admin")

    assert exc_info.value.status == 409
    assert exc_info.value.slug == "invalid-transition"


def test_full_lifecycle_builds_complete_timeline():
    claim = Claim.builder().claim_id("CLM-2026-500").policy_id("POL-2026-001").claimed_amount(800.0).build()

    apply_system_transition(claim, "submit", actor="jean")
    apply_system_transition(claim, "auto_review", reason="Police active")
    apply(claim, "request_info", actor_role="adjuster", reason="Photo du pare-chocs requise", actor="claire")
    apply(claim, "provide_info", actor_role="customer", reason="Photo ajoutée", actor="jean")
    apply(claim, "approve", actor_role="adjuster", reason="Dossier complet", actor="claire")
    apply(claim, "mark_paid", actor_role="admin", reason="Virement effectué", actor="admin")

    assert claim.status == ClaimStatus.PAID.value
    assert [e.to_status for e in claim.timeline] == [
        ClaimStatus.SUBMITTED,
        ClaimStatus.UNDER_REVIEW,
        ClaimStatus.INFO_REQUESTED,
        ClaimStatus.UNDER_REVIEW,
        ClaimStatus.APPROVED,
        ClaimStatus.PAID,
    ]
