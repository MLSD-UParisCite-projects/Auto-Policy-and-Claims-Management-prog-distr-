from datetime import date
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from sqlalchemy.exc import IntegrityError
from sqlmodel.ext.asyncio.session import AsyncSession

from core.errors import ProblemError
from db.models import PolicyRow
from db.repository import PolicyRepository
from db.session import get_session
from domain.coverage import coverage_reasons
from domain.etag import if_match_allows, make_etag
from schemas.policy_schema import (
    PolicyCreate,
    PolicyHistoryEntry,
    PolicyPage,
    PolicyResponse,
    PolicyStatus,
    PolicyUpdate,
    PolicyValidityResponse,
)

router = APIRouter(prefix="/policies", tags=["Policies"])


def get_repository(session: AsyncSession = Depends(get_session)) -> PolicyRepository:
    return PolicyRepository(session)


def _to_response(row: PolicyRow) -> PolicyResponse:
    return PolicyResponse.model_validate(row)


async def _get_or_404(repo: PolicyRepository, policy_id: str) -> PolicyRow:
    row = await repo.get(policy_id)
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Police d'assurance '{policy_id}' introuvable.",
        )
    return row


def _conflict(policy_id: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Une police avec l'ID '{policy_id}' existe déjà.",
    )


IF_MATCH = Header(
    None,
    alias="If-Match",
    description='ETag reçu lors de la lecture de la police (ex: "3"). Obligatoire pour modifier.',
)


def _stale(row: PolicyRow) -> ProblemError:
    return ProblemError(
        status.HTTP_412_PRECONDITION_FAILED,
        "stale-policy",
        f"La police '{row.policy_id}' a été modifiée entre-temps (version actuelle : {row.version}). "
        "Rechargez-la puis réessayez.",
        headers={"ETag": make_etag(row.version)},
    )


async def _conditional_update(
    repo: PolicyRepository, policy_id: str, if_match: Optional[str], values: Dict[str, Any], response: Response
) -> PolicyResponse:
    row = await _get_or_404(repo, policy_id)
    if not if_match:
        raise ProblemError(
            status.HTTP_428_PRECONDITION_REQUIRED,
            "if-match-required",
            "L'en-tête If-Match est obligatoire pour modifier une police. Utilisez l'ETag reçu lors de la lecture.",
            headers={"ETag": make_etag(row.version)},
        )
    if not if_match_allows(if_match, row.version):
        raise _stale(row)
    updated = await repo.update_if_version(policy_id, row.version, values)
    if updated is None:
        current = await _get_or_404(repo, policy_id)
        raise _stale(current)
    response.headers["ETag"] = make_etag(updated.version)
    return _to_response(updated)


@router.get("", response_model=PolicyPage, summary="Lister les polices d'assurance (paginé)")
async def get_all_policies(
    status_filter: Optional[PolicyStatus] = Query(None, alias="status", description="Filtrer par statut"),
    client_id: Optional[str] = Query(None, alias="clientId", description="Filtrer par identifiant client"),
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    repo: PolicyRepository = Depends(get_repository),
):
    rows, total = await repo.list(
        status=status_filter.value if status_filter else None,
        client_id=client_id,
        page=page,
        size=size,
    )
    return PolicyPage(items=[_to_response(r) for r in rows], total=total, page=page, size=size)


@router.get("/{policy_id}", response_model=PolicyResponse, summary="Récupérer une police par son ID")
async def get_policy_by_id(
    policy_id: str, response: Response, repo: PolicyRepository = Depends(get_repository)
):
    row = await _get_or_404(repo, policy_id)
    response.headers["ETag"] = make_etag(row.version)
    return _to_response(row)


@router.get(
    "/{policy_id}/history",
    response_model=List[PolicyHistoryEntry],
    summary="Historique des changements de la police (ex. évolution du bonus-malus)",
)
async def get_policy_history(policy_id: str, repo: PolicyRepository = Depends(get_repository)):
    await _get_or_404(repo, policy_id)
    return await repo.history(policy_id)


@router.get(
    "/{policy_id}/validity",
    response_model=PolicyValidityResponse,
    summary="Vérifier si une police couvre une date donnée (utilisé par le claim-service)",
)
async def check_policy_validity(
    policy_id: str,
    check_date: Optional[date] = Query(None, alias="date", description="Date du sinistre (défaut : aujourd'hui)"),
    repo: PolicyRepository = Depends(get_repository),
):
    row = await _get_or_404(repo, policy_id)
    check_date = check_date or date.today()
    reasons = coverage_reasons(row, check_date)
    return PolicyValidityResponse(
        policy_id=row.policy_id,
        check_date=check_date,
        valid=not reasons,
        status=row.status,
        coverage_type=row.coverage_type,
        coverage_limit=row.coverage_limit,
        deductible=row.deductible,
        reasons=reasons,
    )


@router.post(
    "",
    response_model=PolicyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Créer une nouvelle police",
)
async def create_policy(
    payload: PolicyCreate, response: Response, repo: PolicyRepository = Depends(get_repository)
):
    if await repo.get(payload.policy_id):
        raise _conflict(payload.policy_id)
    try:
        row = await repo.add(PolicyRow(**payload.model_dump()))
    except IntegrityError:
        raise _conflict(payload.policy_id)
    response.headers["ETag"] = make_etag(row.version)
    return _to_response(row)


@router.put(
    "/{policy_id}",
    response_model=PolicyResponse,
    summary="Mettre à jour une police existante (If-Match obligatoire)",
    responses={412: {"description": "Version périmée"}, 428: {"description": "If-Match manquant"}},
)
async def update_policy(
    policy_id: str,
    payload: PolicyUpdate,
    response: Response,
    if_match: Optional[str] = IF_MATCH,
    repo: PolicyRepository = Depends(get_repository),
):
    return await _conditional_update(repo, policy_id, if_match, payload.model_dump(), response)


@router.patch(
    "/{policy_id}/status",
    response_model=PolicyResponse,
    summary="Modifier le statut d'une police (If-Match obligatoire)",
    responses={412: {"description": "Version périmée"}, 428: {"description": "If-Match manquant"}},
)
async def update_policy_status(
    policy_id: str,
    response: Response,
    new_status: PolicyStatus = Query(..., alias="status", description="Nouveau statut"),
    if_match: Optional[str] = IF_MATCH,
    repo: PolicyRepository = Depends(get_repository),
):
    return await _conditional_update(repo, policy_id, if_match, {"status": new_status.value}, response)


@router.delete("/{policy_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Supprimer une police")
async def delete_policy(policy_id: str, repo: PolicyRepository = Depends(get_repository)) -> None:
    row = await _get_or_404(repo, policy_id)
    await repo.delete(row)
