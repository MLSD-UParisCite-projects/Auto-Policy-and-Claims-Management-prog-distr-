from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, Query, Response, status
from sqlmodel.ext.asyncio.session import AsyncSession

from core.errors import ProblemError, problem_responses
from db import repository
from db.models import ClaimRow
from db.session import get_session
from domain.state_machine import apply, apply_legacy_status, apply_system_transition
from schemas.claim_schema import (
    ClaimCreate,
    ClaimEventResponse,
    ClaimResponse,
    ClaimStatus,
    ClaimUpdate,
    ClaimWithPolicyResponse,
    TransitionRequest,
)
from services.policy_client import evaluate_claim_with_policy, fetch_policy

router = APIRouter(prefix="/claims", tags=["Claims"])


def _to_response(row: ClaimRow) -> ClaimResponse:
    return ClaimResponse(
        claim_id=row.claim_id,
        policy_id=row.policy_id,
        client_id=row.client_id,
        description=row.description,
        claimed_amount=row.claimed_amount,
        approved_amount=row.approved_amount,
        at_fault=row.at_fault,
        assessment_id=row.assessment_id,
        status=ClaimStatus(row.status),
        incident_date=row.incident_date,
        declaration_date=row.declaration_date,
        rejection_reason=row.rejection_reason,
        version=row.version,
        created_at=row.created_at,
        updated_at=row.updated_at,
        timeline=[
            ClaimEventResponse(
                at=e.at,
                actor=e.actor,
                from_status=ClaimStatus(e.from_status) if e.from_status is not None else None,
                to_status=ClaimStatus(e.to_status),
                action=e.action,
                reason=e.reason,
            )
            for e in row.events
        ],
    )


@router.get(
    "",
    response_model=List[ClaimResponse],
    responses=problem_responses(422),
    summary="Lister tous les sinistres",
)
async def get_all_claims(
    status_filter: Optional[ClaimStatus] = Query(None, alias="status", description="Filtrer par statut"),
    policy_id: Optional[str] = Query(None, alias="policyId", description="Filtrer par identifiant de police"),
    session: AsyncSession = Depends(get_session),
) -> List[ClaimResponse]:
    rows = await repository.list_claims(session, status_filter=status_filter, policy_id=policy_id)
    return [_to_response(r) for r in rows]


@router.get(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(404),
    summary="Récupérer un sinistre par son ID (avec sa timeline)",
)
async def get_claim_by_id(
    claim_id: str,
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    return _to_response(claim)


@router.get(
    "/{claim_id}/details",
    response_model=ClaimWithPolicyResponse,
    responses=problem_responses(404, 503),
    summary="Récupérer un sinistre enrichi avec les détails de sa police",
)
async def get_claim_with_policy_details(
    claim_id: str,
    session: AsyncSession = Depends(get_session),
) -> ClaimWithPolicyResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    policy_data = await fetch_policy(claim.policy_id) if claim.policy_id else None
    base = _to_response(claim).model_dump(by_alias=True)
    return ClaimWithPolicyResponse(**base, policy=policy_data)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ClaimResponse,
    responses=problem_responses(404, 409, 422, 503),
    summary="Déclarer un nouveau sinistre",
)
async def create_claim(
    payload: ClaimCreate,
    x_user_id: Optional[str] = Header(None, alias="X-User-Id"),
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim_id = payload.claim_id or await repository.next_claim_id(session)
    if await repository.get(session, claim_id) is not None:
        raise ProblemError(
            status.HTTP_409_CONFLICT,
            "claim-already-exists",
            f"Un sinistre avec l'ID '{claim_id}' existe déjà.",
        )

    policy_data = await fetch_policy(payload.policy_id)
    if not policy_data:
        raise ProblemError(
            status.HTTP_404_NOT_FOUND,
            "policy-not-found",
            f"Impossible de créer le sinistre : la police '{payload.policy_id}' n'existe pas dans policy-service.",
        )

    row = ClaimRow(
        claim_id=claim_id,
        policy_id=payload.policy_id,
        client_id=policy_data.get("clientId") or policy_data.get("client_id"),
        description=payload.description,
        claimed_amount=payload.claimed_amount,
        at_fault=payload.at_fault,
        assessment_id=payload.assessment_id,
        incident_date=payload.incident_date,
        declaration_date=date.today(),
    )
    submit_event = apply_system_transition(row, "submit", actor=x_user_id or "customer")
    eval_event = evaluate_claim_with_policy(row, policy_data)
    row.events = [
        repository.event_to_row(claim_id, submit_event),
        repository.event_to_row(claim_id, eval_event),
    ]

    saved = await repository.add(session, row)
    return _to_response(saved)


@router.post(
    "/{claim_id}/transitions",
    response_model=ClaimResponse,
    responses=problem_responses(403, 404, 409, 422),
    summary="Faire évoluer le statut d'un sinistre via la machine à états",
)
async def transition_claim(
    claim_id: str,
    payload: TransitionRequest,
    x_user_role: Optional[str] = Header(None, alias="X-User-Role", description="Rôle : customer, adjuster ou admin"),
    x_user_id: Optional[str] = Header(None, alias="X-User-Id", description="Identifiant de l'utilisateur"),
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    event = apply(claim, payload.action, actor_role=x_user_role, reason=payload.reason, actor=x_user_id)
    claim.events.append(repository.event_to_row(claim_id, event))
    saved = await repository.save(session, claim)
    return _to_response(saved)


@router.put(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422, 503),
    summary="Mettre à jour un sinistre existant",
)
async def update_claim(
    claim_id: str,
    payload: ClaimUpdate,
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    policy_data = await fetch_policy(payload.policy_id)
    if not policy_data:
        raise ProblemError(
            status.HTTP_404_NOT_FOUND,
            "policy-not-found",
            f"La police '{payload.policy_id}' n'existe pas dans policy-service.",
        )

    claim.policy_id = payload.policy_id
    claim.client_id = policy_data.get("clientId") or policy_data.get("client_id") or claim.client_id
    claim.description = payload.description
    claim.claimed_amount = payload.claimed_amount
    claim.at_fault = payload.at_fault
    claim.assessment_id = payload.assessment_id
    claim.incident_date = payload.incident_date

    submit_event = apply_system_transition(claim, "submit", reason="Mise à jour du sinistre.")
    eval_event = evaluate_claim_with_policy(claim, policy_data)
    claim.events.append(repository.event_to_row(claim_id, submit_event))
    claim.events.append(repository.event_to_row(claim_id, eval_event))

    saved = await repository.save(session, claim)
    return _to_response(saved)


@router.patch(
    "/{claim_id}/status",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422),
    deprecated=True,
    summary="[Déprécié] Modifier le statut d'un sinistre — utiliser POST /claims/{claim_id}/transitions",
)
async def update_claim_status(
    claim_id: str,
    response: Response,
    new_status: ClaimStatus = Query(..., alias="status", description="Nouveau statut du sinistre"),
    rejection_reason: Optional[str] = Query(None, alias="rejectionReason", description="Motif en cas de rejet"),
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    response.headers["Deprecation"] = "true"
    response.headers["Link"] = f'</claims/{claim_id}/transitions>; rel="successor-version"'
    event = apply_legacy_status(claim, new_status, reason=rejection_reason)
    claim.events.append(repository.event_to_row(claim_id, event))
    saved = await repository.save(session, claim)
    return _to_response(saved)


@router.delete(
    "/{claim_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=problem_responses(404),
    summary="Supprimer un sinistre",
)
async def delete_claim(
    claim_id: str,
    session: AsyncSession = Depends(get_session),
) -> None:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    await repository.delete(session, claim)
