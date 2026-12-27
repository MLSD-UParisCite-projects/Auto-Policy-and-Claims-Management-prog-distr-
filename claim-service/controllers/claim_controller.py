from datetime import date
from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, Header, Path, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlmodel.ext.asyncio.session import AsyncSession

from core.errors import ProblemError, problem_responses
from core.idempotency import canonical_hash
from db import repository
from db.models import ClaimRow, IdempotencyKeyRow
from db.session import get_session
from domain.state_machine import apply, apply_legacy_status, apply_system_transition
from domain.triage import AssessmentSnapshot, triage_claim
from events.outbox import CLAIM_CREATED, CLAIM_STATUS_CHANGED, build_outbox_row
from schemas.claim_schema import (
    NO_NUL,
    ClaimCreate,
    ClaimEventResponse,
    ClaimResponse,
    ClaimStats,
    ClaimStatus,
    ClaimUpdate,
    ClaimWithPolicyResponse,
    TransitionRequest,
)
from services.assessment_client import AssessmentClient, get_assessment_client
from services.policy_grpc import PolicyGrpcClient, get_policy_client

router = APIRouter(prefix="/claims", tags=["Claims"])

ClaimId = Annotated[str, Path(min_length=1, max_length=64, pattern=NO_NUL)]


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
        priority=row.priority,
        assessment=row.assessment,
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
    policy_id: Optional[str] = Query(
        None, alias="policyId", max_length=64, pattern=NO_NUL, description="Filtrer par identifiant de police"
    ),
    session: AsyncSession = Depends(get_session),
) -> List[ClaimResponse]:
    rows = await repository.list_claims(session, status_filter=status_filter, policy_id=policy_id)
    return [_to_response(r) for r in rows]


@router.get(
    "/stats",
    response_model=ClaimStats,
    summary="Statistiques agrégées des sinistres (pour le tableau de bord BFF)",
)
async def get_claim_stats(
    session: AsyncSession = Depends(get_session),
) -> ClaimStats:
    return await repository.stats(session)


@router.get(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422),
    summary="Récupérer un sinistre par son ID (avec sa timeline)",
)
async def get_claim_by_id(
    claim_id: ClaimId,
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    return _to_response(claim)


@router.get(
    "/{claim_id}/details",
    response_model=ClaimWithPolicyResponse,
    responses=problem_responses(404, 422, 503),
    summary="Récupérer un sinistre enrichi avec les détails de sa police (via gRPC)",
)
async def get_claim_with_policy_details(
    claim_id: ClaimId,
    session: AsyncSession = Depends(get_session),
    policy_client: PolicyGrpcClient = Depends(get_policy_client),
) -> ClaimWithPolicyResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    policy_data = await policy_client.get_policy(claim.policy_id) if claim.policy_id else None
    base = _to_response(claim).model_dump(by_alias=True)
    return ClaimWithPolicyResponse(**base, policy=policy_data)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ClaimResponse,
    responses=problem_responses(400, 404, 422, 503),
    summary="Déclarer un nouveau sinistre (idempotent + vérification gRPC CheckCoverage + outbox)",
)
async def create_claim(
    payload: ClaimCreate,
    idempotency_key: Optional[str] = Header(
        None,
        alias="Idempotency-Key",
        max_length=128,
        pattern=NO_NUL,
        description="Clé unique d'idempotence (UUID recommandé) pour éviter les doublons",
    ),
    x_user_id: Optional[str] = Header(None, alias="X-User-Id", max_length=128, pattern=NO_NUL),
    x_request_id: Optional[str] = Header(None, alias="X-Request-ID", max_length=128, pattern=NO_NUL),
    session: AsyncSession = Depends(get_session),
    policy_client: PolicyGrpcClient = Depends(get_policy_client),
    assessment_client: AssessmentClient = Depends(get_assessment_client),
):
    if not idempotency_key or not idempotency_key.strip():
        raise ProblemError(
            status.HTTP_400_BAD_REQUEST,
            "missing-idempotency-key",
            "Le header 'Idempotency-Key' est obligatoire pour déclarer un sinistre.",
        )

    key = idempotency_key.strip()
    req_hash = canonical_hash(payload)

    existing_key = await repository.get_idempotency_key(session, key)
    if existing_key is not None:
        if existing_key.request_hash != req_hash:
            raise ProblemError(
                422,
                "idempotency-key-reused",
                "Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.",
            )
        return JSONResponse(status_code=existing_key.status_code, content=existing_key.response_json)

    decision = await policy_client.check_coverage(
        policy_id=payload.policy_id,
        incident_date=payload.incident_date,
        claimed_amount=payload.claimed_amount,
    )

    assessment_raw = None
    assessment_unavailable = False
    if payload.assessment_id:
        assessment_raw, assessment_unavailable = await assessment_client.fetch_assessment(
            payload.assessment_id,
            request_id=x_request_id,
        )
    assessment_snapshot = AssessmentSnapshot.from_dict(assessment_raw) if assessment_raw else None

    outcome = triage_claim(
        covered=decision.covered,
        coverage_reasons=decision.reasons,
        payable_amount=decision.payable_amount,
        assessment=assessment_snapshot,
        assessment_unavailable=assessment_unavailable,
    )

    claim_id = await repository.next_claim_id(session)
    row = ClaimRow(
        claim_id=claim_id,
        policy_id=payload.policy_id,
        client_id=decision.client_id,
        description=payload.description,
        claimed_amount=payload.claimed_amount,
        approved_amount=outcome.approved_amount,
        at_fault=payload.at_fault,
        assessment_id=payload.assessment_id,
        priority=outcome.priority,
        assessment=assessment_raw,
        incident_date=payload.incident_date,
        declaration_date=date.today(),
    )
    submit_event = apply_system_transition(row, "submit", actor=x_user_id or "customer")
    eval_event = apply_system_transition(row, outcome.action, reason=outcome.reason, actor="system")
    row.events = [
        repository.event_to_row(claim_id, submit_event),
        repository.event_to_row(claim_id, eval_event),
    ]

    outbox_rows = [
        build_outbox_row(CLAIM_CREATED, row, from_status=None, to_status=submit_event.to_status.value),
        build_outbox_row(
            CLAIM_STATUS_CHANGED,
            row,
            from_status=eval_event.from_status.value if eval_event.from_status is not None else None,
            to_status=eval_event.to_status.value,
        ),
    ]

    response_json = _to_response(row).model_dump(mode="json", by_alias=True)
    idem_row = IdempotencyKeyRow(
        key=key,
        request_hash=req_hash,
        status_code=status.HTTP_201_CREATED,
        response_json=response_json,
    )

    try:
        await repository.add_with_idempotency(session, row, idem_row, outbox_rows=outbox_rows)
    except IntegrityError:
        await session.rollback()
        raced = await repository.get_idempotency_key(session, key)
        if raced is not None:
            if raced.request_hash != req_hash:
                raise ProblemError(
                    422,
                    "idempotency-key-reused",
                    "Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.",
                ) from None
            return JSONResponse(status_code=raced.status_code, content=raced.response_json)
        raise

    return JSONResponse(status_code=status.HTTP_201_CREATED, content=response_json)


@router.post(
    "/{claim_id}/transitions",
    response_model=ClaimResponse,
    responses=problem_responses(400, 403, 404, 409, 422),
    summary="Faire évoluer le statut d'un sinistre via la machine à états",
)
async def transition_claim(
    claim_id: ClaimId,
    payload: TransitionRequest,
    x_user_role: Optional[str] = Header(
        None, alias="X-User-Role", max_length=32, pattern=NO_NUL, description="Rôle : customer, adjuster ou admin"
    ),
    x_user_id: Optional[str] = Header(
        None, alias="X-User-Id", max_length=128, pattern=NO_NUL, description="Identifiant de l'utilisateur"
    ),
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    event = apply(claim, payload.action, actor_role=x_user_role, reason=payload.reason, actor=x_user_id)
    claim.events.append(repository.event_to_row(claim_id, event))
    outbox_row = build_outbox_row(
        CLAIM_STATUS_CHANGED,
        claim,
        from_status=event.from_status.value if event.from_status is not None else None,
        to_status=event.to_status.value,
    )
    saved = await repository.save(session, claim, outbox_rows=[outbox_row])
    return _to_response(saved)


@router.put(
    "/{claim_id}",
    response_model=ClaimResponse,
    responses=problem_responses(400, 404, 422, 503),
    summary="Mettre à jour un sinistre existant",
)
async def update_claim(
    claim_id: ClaimId,
    payload: ClaimUpdate,
    x_request_id: Optional[str] = Header(None, alias="X-Request-ID", max_length=128, pattern=NO_NUL),
    session: AsyncSession = Depends(get_session),
    policy_client: PolicyGrpcClient = Depends(get_policy_client),
    assessment_client: AssessmentClient = Depends(get_assessment_client),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    decision = await policy_client.check_coverage(
        policy_id=payload.policy_id,
        incident_date=payload.incident_date,
        claimed_amount=payload.claimed_amount,
    )

    assessment_raw = claim.assessment
    assessment_unavailable = False
    if payload.assessment_id:
        assessment_raw, assessment_unavailable = await assessment_client.fetch_assessment(
            payload.assessment_id,
            request_id=x_request_id,
        )
    assessment_snapshot = AssessmentSnapshot.from_dict(assessment_raw) if assessment_raw else None

    outcome = triage_claim(
        covered=decision.covered,
        coverage_reasons=decision.reasons,
        payable_amount=decision.payable_amount,
        assessment=assessment_snapshot,
        assessment_unavailable=assessment_unavailable,
    )

    claim.policy_id = payload.policy_id
    claim.client_id = decision.client_id or claim.client_id
    claim.description = payload.description
    claim.claimed_amount = payload.claimed_amount
    claim.approved_amount = outcome.approved_amount
    claim.at_fault = payload.at_fault
    claim.assessment_id = payload.assessment_id
    claim.priority = outcome.priority
    claim.assessment = assessment_raw
    claim.incident_date = payload.incident_date

    submit_event = apply_system_transition(claim, "submit", reason="Mise à jour du sinistre.")
    eval_event = apply_system_transition(claim, outcome.action, reason=outcome.reason, actor="system")
    claim.events.append(repository.event_to_row(claim_id, submit_event))
    claim.events.append(repository.event_to_row(claim_id, eval_event))
    outbox_row = build_outbox_row(
        CLAIM_STATUS_CHANGED,
        claim,
        from_status=eval_event.from_status.value if eval_event.from_status is not None else None,
        to_status=eval_event.to_status.value,
    )

    saved = await repository.save(session, claim, outbox_rows=[outbox_row])
    return _to_response(saved)


@router.patch(
    "/{claim_id}/status",
    response_model=ClaimResponse,
    responses=problem_responses(404, 422),
    deprecated=True,
    summary="[Déprécié] Modifier le statut d'un sinistre — utiliser POST /claims/{claim_id}/transitions",
)
async def update_claim_status(
    claim_id: ClaimId,
    response: Response,
    new_status: ClaimStatus = Query(..., alias="status", description="Nouveau statut du sinistre"),
    rejection_reason: Optional[str] = Query(
        None, alias="rejectionReason", max_length=1000, pattern=NO_NUL, description="Motif en cas de rejet"
    ),
    session: AsyncSession = Depends(get_session),
) -> ClaimResponse:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")

    response.headers["Deprecation"] = "true"
    response.headers["Link"] = f'</claims/{claim_id}/transitions>; rel="successor-version"'
    event = apply_legacy_status(claim, new_status, reason=rejection_reason)
    claim.events.append(repository.event_to_row(claim_id, event))
    outbox_row = build_outbox_row(
        CLAIM_STATUS_CHANGED,
        claim,
        from_status=event.from_status.value if event.from_status is not None else None,
        to_status=event.to_status.value,
    )
    saved = await repository.save(session, claim, outbox_rows=[outbox_row])
    return _to_response(saved)


@router.delete(
    "/{claim_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=problem_responses(404, 422),
    summary="Supprimer un sinistre",
)
async def delete_claim(
    claim_id: ClaimId,
    session: AsyncSession = Depends(get_session),
) -> None:
    claim = await repository.get(session, claim_id)
    if not claim:
        raise ProblemError(status.HTTP_404_NOT_FOUND, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    await repository.delete(session, claim)
