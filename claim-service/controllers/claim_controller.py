from datetime import date, datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Header, Query, Response, status

from core.errors import ProblemError, problem_responses
from domain.state_machine import ClaimEvent, apply, apply_legacy_status, apply_system_transition
from models.claim import Claim
from schemas.claim_schema import (
    ClaimCreate,
    ClaimResponse,
    ClaimStatus,
    ClaimUpdate,
    ClaimWithPolicyResponse,
    TransitionRequest,
)
from services.policy_client import evaluate_claim_with_policy, fetch_policy

router = APIRouter(prefix="/claims", tags=["Claims"])


def _seed_claims() -> Dict[str, Claim]:
    return {
        "CLM-2026-001": (
            Claim.builder()
            .claim_id("CLM-2026-001")
            .policy_id("POL-2026-001")
            .description("Accrochage pare-chocs avant sur parking")
            .claimed_amount(1200.0)
            .approved_amount(900.0)
            .at_fault(True)
            .status(ClaimStatus.APPROVED.value)
            .incident_date(date(2026, 3, 15))
            .declaration_date(date(2026, 3, 16))
            .timeline(
                [
                    ClaimEvent(
                        at=datetime(2026, 3, 16, 9, 0, tzinfo=timezone.utc),
                        actor="customer",
                        from_status=None,
                        to_status=ClaimStatus.SUBMITTED,
                        action="submit",
                    ),
                    ClaimEvent(
                        at=datetime(2026, 3, 16, 9, 0, 1, tzinfo=timezone.utc),
                        actor="system",
                        from_status=ClaimStatus.SUBMITTED,
                        to_status=ClaimStatus.UNDER_REVIEW,
                        action="auto_review",
                        reason="Police active vérifiée ; dossier transmis à l'instruction.",
                    ),
                    ClaimEvent(
                        at=datetime(2026, 3, 17, 14, 30, tzinfo=timezone.utc),
                        actor="claire",
                        from_status=ClaimStatus.UNDER_REVIEW,
                        to_status=ClaimStatus.APPROVED,
                        action="approve",
                        reason="Dommages conformes au constat.",
                    ),
                ]
            )
            .build()
        ),
        "CLM-2026-002": (
            Claim.builder()
            .claim_id("CLM-2026-002")
            .policy_id("POL-2026-002")
            .description("Bris de glace pare-brise avant")
            .claimed_amount(350.0)
            .approved_amount(350.0)
            .at_fault(False)
            .status(ClaimStatus.UNDER_REVIEW.value)
            .incident_date(date(2026, 4, 10))
            .declaration_date(date(2026, 4, 11))
            .timeline(
                [
                    ClaimEvent(
                        at=datetime(2026, 4, 11, 10, 0, tzinfo=timezone.utc),
                        actor="customer",
                        from_status=None,
                        to_status=ClaimStatus.SUBMITTED,
                        action="submit",
                    ),
                    ClaimEvent(
                        at=datetime(2026, 4, 11, 10, 0, 1, tzinfo=timezone.utc),
                        actor="system",
                        from_status=ClaimStatus.SUBMITTED,
                        to_status=ClaimStatus.UNDER_REVIEW,
                        action="auto_review",
                        reason="Police active vérifiée ; dossier transmis à l'instruction.",
                    ),
                ]
            )
            .build()
        ),
    }


claims_db: Dict[str, Claim] = _seed_claims()


def _next_claim_id() -> str:
    year = date.today().year
    seq = len(claims_db) + 1
    while f"CLM-{year}-{seq:03d}" in claims_db:
        seq += 1
    return f"CLM-{year}-{seq:03d}"


@router.get(
    "",
    response_model=List[ClaimResponse],
    responses=problem_responses(422),
    summary="Lister tous les sinistres",
)
def get_all_claims(
    status_filter: Optional[ClaimStatus] = Query(None, alias="status", description="Filtrer par statut"),
    policy_id: Optional[str] = Query(None, alias="policyId", description="Filtrer par identifiant de police"),
) -> List[ClaimResponse]:
    results = list(claims_db.values())
    if status_filter is not None:
        results = [c for c in results if c.status == status_filter.value]
    if policy_id:
        results = [c for c in results if c.policy_id == policy_id]
    return [ClaimResponse.model_validate(c) for c in results]


@router.get(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(404),
    summary="Récupérer un sinistre par son ID (avec sa timeline)",
)
def get_claim_by_id(claim_id: str) -> ClaimResponse:
    claim = claims_db.get(claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    return ClaimResponse.model_validate(claim)


@router.get(
    "/{claim_id}/details",
    response_model=ClaimWithPolicyResponse,
    responses=problem_responses(404, 503),
    summary="Récupérer un sinistre enrichi avec les détails de sa police",
)
def get_claim_with_policy_details(claim_id: str) -> ClaimWithPolicyResponse:
    claim = claims_db.get(claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    policy_data = fetch_policy(claim.policy_id) if claim.policy_id else None
    base = ClaimResponse.model_validate(claim).model_dump(by_alias=True)
    return ClaimWithPolicyResponse(**base, policy=policy_data)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ClaimResponse,
    responses=problem_responses(404, 409, 422, 503),
    summary="Déclarer un nouveau sinistre",
)
def create_claim(
    payload: ClaimCreate,
    x_user_id: Optional[str] = Header(None, alias="X-User-Id"),
) -> ClaimResponse:
    claim_id = payload.claim_id or _next_claim_id()
    if claim_id in claims_db:
        raise ProblemError(
            status.HTTP_409_CONFLICT,
            "claim-already-exists",
            f"Un sinistre avec l'ID '{claim_id}' existe déjà.",
        )

    policy_data = fetch_policy(payload.policy_id)
    if not policy_data:
        raise ProblemError(
            status.HTTP_404_NOT_FOUND,
            "policy-not-found",
            f"Impossible de créer le sinistre : la police '{payload.policy_id}' n'existe pas dans policy-service.",
        )

    claim = (
        Claim.builder()
        .claim_id(claim_id)
        .policy_id(payload.policy_id)
        .description(payload.description)
        .claimed_amount(payload.claimed_amount)
        .at_fault(payload.at_fault)
        .assessment_id(payload.assessment_id)
        .incident_date(payload.incident_date)
        .declaration_date(date.today())
        .build()
    )
    apply_system_transition(claim, "submit", actor=x_user_id or "customer")
    evaluate_claim_with_policy(claim, policy_data)
    claims_db[claim_id] = claim
    return ClaimResponse.model_validate(claim)


@router.post(
    "/{claim_id}/transitions",
    response_model=ClaimResponse,
    responses=problem_responses(403, 404, 409, 422),
    summary="Faire évoluer le statut d'un sinistre via la machine à états",
)
def transition_claim(
    claim_id: str,
    payload: TransitionRequest,
    x_user_role: Optional[str] = Header(None, alias="X-User-Role", description="Rôle : customer, adjuster ou admin"),
    x_user_id: Optional[str] = Header(None, alias="X-User-Id", description="Identifiant de l'utilisateur"),
) -> ClaimResponse:
    claim = claims_db.get(claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    apply(claim, payload.action, actor_role=x_user_role, reason=payload.reason, actor=x_user_id)
    return ClaimResponse.model_validate(claim)


@router.put(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422, 503),
    summary="Mettre à jour un sinistre existant",
)
def update_claim(claim_id: str, payload: ClaimUpdate) -> ClaimResponse:
    existing = claims_db.get(claim_id)
    if not existing:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    policy_data = fetch_policy(payload.policy_id)
    if not policy_data:
        raise ProblemError(
            status.HTTP_404_NOT_FOUND,
            "policy-not-found",
            f"La police '{payload.policy_id}' n'existe pas dans policy-service.",
        )

    updated = (
        Claim.builder()
        .claim_id(claim_id)
        .policy_id(payload.policy_id)
        .description(payload.description)
        .claimed_amount(payload.claimed_amount)
        .at_fault(payload.at_fault)
        .assessment_id(payload.assessment_id)
        .incident_date(payload.incident_date)
        .declaration_date(existing.declaration_date)
        .timeline(existing.timeline)
        .build()
    )
    apply_system_transition(updated, "submit", reason="Mise à jour du sinistre.")
    evaluate_claim_with_policy(updated, policy_data)
    claims_db[claim_id] = updated
    return ClaimResponse.model_validate(updated)


@router.patch(
    "/{claim_id}/status",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422),
    deprecated=True,
    summary="[Déprécié] Modifier le statut d'un sinistre — utiliser POST /claims/{claim_id}/transitions",
)
def update_claim_status(
    claim_id: str,
    response: Response,
    new_status: ClaimStatus = Query(..., alias="status", description="Nouveau statut du sinistre"),
    rejection_reason: Optional[str] = Query(None, alias="rejectionReason", description="Motif en cas de rejet"),
) -> ClaimResponse:
    claim = claims_db.get(claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    response.headers["Deprecation"] = "true"
    response.headers["Link"] = f'</claims/{claim_id}/transitions>; rel="successor-version"'
    apply_legacy_status(claim, new_status, reason=rejection_reason)
    return ClaimResponse.model_validate(claim)


@router.delete(
    "/{claim_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=problem_responses(404),
    summary="Supprimer un sinistre",
)
def delete_claim(claim_id: str) -> None:
    if claim_id not in claims_db:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    del claims_db[claim_id]
