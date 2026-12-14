from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import PolicyRow
from db.repository import PolicyRepository
from db.session import get_session
from domain.coverage import coverage_reasons
from schemas.policy_schema import (
    PolicyCreate,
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
async def get_policy_by_id(policy_id: str, repo: PolicyRepository = Depends(get_repository)):
    return _to_response(await _get_or_404(repo, policy_id))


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
async def create_policy(payload: PolicyCreate, repo: PolicyRepository = Depends(get_repository)):
    if await repo.get(payload.policy_id):
        raise _conflict(payload.policy_id)
    try:
        row = await repo.add(PolicyRow(**payload.model_dump()))
    except IntegrityError:
        raise _conflict(payload.policy_id)
    return _to_response(row)


@router.put("/{policy_id}", response_model=PolicyResponse, summary="Mettre à jour une police existante")
async def update_policy(policy_id: str, payload: PolicyUpdate, repo: PolicyRepository = Depends(get_repository)):
    row = await _get_or_404(repo, policy_id)
    return _to_response(await repo.update(row, payload.model_dump()))


@router.patch("/{policy_id}/status", response_model=PolicyResponse, summary="Modifier le statut d'une police")
async def update_policy_status(
    policy_id: str,
    new_status: PolicyStatus = Query(..., alias="status", description="Nouveau statut"),
    repo: PolicyRepository = Depends(get_repository),
):
    row = await _get_or_404(repo, policy_id)
    return _to_response(await repo.update(row, {"status": new_status.value}))


@router.delete("/{policy_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Supprimer une police")
async def delete_policy(policy_id: str, repo: PolicyRepository = Depends(get_repository)) -> None:
    row = await _get_or_404(repo, policy_id)
    await repo.delete(row)
