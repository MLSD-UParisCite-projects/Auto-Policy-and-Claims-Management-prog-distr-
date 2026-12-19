from datetime import date
from typing import List, Optional

from sqlalchemy.orm import selectinload
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import ClaimEventRow, ClaimRow, utcnow
from domain.state_machine import ClaimEvent
from schemas.claim_schema import ClaimStatus


def event_to_row(claim_id: str, event: ClaimEvent) -> ClaimEventRow:
    return ClaimEventRow(
        claim_id=claim_id,
        at=event.at,
        actor=event.actor,
        from_status=event.from_status.value if event.from_status is not None else None,
        to_status=event.to_status.value,
        action=event.action,
        reason=event.reason,
    )


async def get(session: AsyncSession, claim_id: str) -> Optional[ClaimRow]:
    stmt = select(ClaimRow).where(ClaimRow.claim_id == claim_id).options(selectinload(ClaimRow.events))
    result = await session.exec(stmt)
    return result.first()


async def list_claims(
    session: AsyncSession,
    status_filter: Optional[ClaimStatus] = None,
    policy_id: Optional[str] = None,
) -> List[ClaimRow]:
    stmt = select(ClaimRow).options(selectinload(ClaimRow.events)).order_by(ClaimRow.created_at.asc())
    if status_filter is not None:
        stmt = stmt.where(ClaimRow.status == status_filter.value)
    if policy_id:
        stmt = stmt.where(ClaimRow.policy_id == policy_id)
    result = await session.exec(stmt)
    return list(result.all())


async def add(session: AsyncSession, claim: ClaimRow) -> ClaimRow:
    session.add(claim)
    await session.commit()
    loaded = await get(session, claim.claim_id)
    assert loaded is not None
    return loaded


async def save(session: AsyncSession, claim: ClaimRow) -> ClaimRow:
    claim.version += 1
    claim.updated_at = utcnow()
    session.add(claim)
    await session.commit()
    loaded = await get(session, claim.claim_id)
    assert loaded is not None
    return loaded


async def delete(session: AsyncSession, claim: ClaimRow) -> None:
    await session.delete(claim)
    await session.commit()


async def next_claim_id(session: AsyncSession) -> str:
    year = date.today().year
    prefix = f"CLM-{year}-"
    stmt = select(ClaimRow.claim_id).where(ClaimRow.claim_id.like(f"{prefix}%"))
    existing = set((await session.exec(stmt)).all())
    seq = len(existing) + 1
    while f"{prefix}{seq:03d}" in existing:
        seq += 1
    return f"{prefix}{seq:03d}"
