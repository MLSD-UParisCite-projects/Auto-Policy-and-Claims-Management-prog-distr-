from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Dict, List, Optional, Sequence

from sqlalchemy import text
from sqlalchemy.orm import selectinload
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import ClaimEventRow, ClaimRow, IdempotencyKeyRow, OutboxRow, utcnow
from domain.state_machine import ClaimEvent
from schemas.claim_schema import ClaimStats, ClaimStatus, DailyClaimCount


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


async def get_idempotency_key(session: AsyncSession, key: str) -> Optional[IdempotencyKeyRow]:
    return await session.get(IdempotencyKeyRow, key)


async def add_with_idempotency(
    session: AsyncSession,
    claim: ClaimRow,
    idempotency_row: IdempotencyKeyRow,
    outbox_rows: Sequence[OutboxRow] = (),
) -> ClaimRow:
    """Enregistre le sinistre, sa timeline, la clé d'idempotence et les événements outbox en 1 transaction."""
    session.add(claim)
    session.add(idempotency_row)
    for outbox_row in outbox_rows:
        session.add(outbox_row)
    await session.commit()
    loaded = await get(session, claim.claim_id)
    assert loaded is not None
    return loaded


async def save(
    session: AsyncSession,
    claim: ClaimRow,
    outbox_rows: Sequence[OutboxRow] = (),
) -> ClaimRow:
    """Sauvegarde le sinistre, sa timeline et les événements outbox dans une seule transaction."""
    claim.version += 1
    claim.updated_at = utcnow()
    session.add(claim)
    for outbox_row in outbox_rows:
        session.add(outbox_row)
    await session.commit()
    loaded = await get(session, claim.claim_id)
    assert loaded is not None
    return loaded


async def delete(session: AsyncSession, claim: ClaimRow) -> None:
    await session.delete(claim)
    await session.commit()


async def next_claim_id(session: AsyncSession) -> str:
    """Génère un identifiant serveur CLM-<année>-<6 chiffres> via la séquence PostgreSQL claim_id_seq."""
    year = date.today().year
    prefix = f"CLM-{year}-"
    conn = await session.connection()
    if conn.dialect.name == "postgresql":
        result = await session.exec(text("SELECT nextval('claim_id_seq')"))
        seq_val = int(result.scalar_one())
        return f"{prefix}{seq_val:06d}"

    stmt = select(ClaimRow.claim_id).where(ClaimRow.claim_id.like(f"{prefix}%"))
    existing = (await session.exec(stmt)).all()
    max_seq = 0
    for cid in existing:
        suffix = cid.removeprefix(prefix)
        if len(suffix) == 6 and suffix.isdigit():
            max_seq = max(max_seq, int(suffix))
    return f"{prefix}{max_seq + 1:06d}"


FINAL_STATUSES = {ClaimStatus.APPROVED.value, ClaimStatus.REJECTED.value, ClaimStatus.PAID.value}


async def stats(session: AsyncSession) -> ClaimStats:
    """Calcule les statistiques agrégées des sinistres pour le tableau de bord BFF."""
    rows = await list_claims(session)
    total = len(rows)
    count_by_status = dict(Counter(r.status for r in rows))

    stp_count = sum(1 for r in rows if any(e.action == "auto_approve" for e in r.events))
    stp_rate = round(stp_count / total, 4) if total else 0.0

    approved_total = round(
        sum(r.approved_amount for r in rows if r.status in (ClaimStatus.APPROVED.value, ClaimStatus.PAID.value)),
        2,
    )

    cycle_hours: List[float] = []
    for r in rows:
        if not r.events:
            continue
        submitted_ev = next((e for e in r.events if e.to_status == ClaimStatus.SUBMITTED.value), r.events[0])
        final_ev = next((e for e in r.events if e.to_status in FINAL_STATUSES), None)
        if final_ev is not None:
            delta_h = (final_ev.at - submitted_ev.at).total_seconds() / 3600.0
            cycle_hours.append(max(0.0, delta_h))
    avg_cycle_hours = round(sum(cycle_hours) / len(cycle_hours), 2) if cycle_hours else 0.0

    today = date.today()
    cutoff = today - timedelta(days=29)
    daily_buckets: Dict[date, Counter] = defaultdict(Counter)
    for r in rows:
        if cutoff <= r.declaration_date <= today:
            daily_buckets[r.declaration_date][r.status] += 1

    last_30_days = [
        DailyClaimCount(
            day=day,
            total=sum(counts.values()),
            by_status=dict(counts),
        )
        for day, counts in sorted(daily_buckets.items())
    ]

    return ClaimStats(
        total=total,
        count_by_status=count_by_status,
        stp_rate=stp_rate,
        avg_cycle_hours=avg_cycle_hours,
        approved_total=approved_total,
        last_30_days=last_30_days,
    )
