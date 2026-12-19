import asyncio
from datetime import date, datetime, timezone
from typing import List

from sqlalchemy.exc import IntegrityError
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import ClaimEventRow, ClaimRow
from db.session import dispose_engine, new_session
from domain.state_machine import ClaimEvent
from models.claim import Claim
from schemas.claim_schema import ClaimStatus


def demo_claims() -> List[tuple[Claim, str]]:
    return [
        (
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
            .build(),
            "CLI-001",
        ),
        (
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
            .build(),
            "CLI-002",
        ),
    ]


async def seed(session: AsyncSession) -> int:
    created = 0
    for claim, client_id in demo_claims():
        assert claim.claim_id is not None
        assert claim.policy_id is not None
        assert claim.description is not None
        assert claim.incident_date is not None
        if await session.get(ClaimRow, claim.claim_id) is not None:
            continue
        row = ClaimRow(
            claim_id=claim.claim_id,
            policy_id=claim.policy_id,
            client_id=client_id,
            description=claim.description,
            claimed_amount=claim.claimed_amount,
            approved_amount=claim.approved_amount,
            at_fault=claim.at_fault,
            assessment_id=claim.assessment_id,
            status=claim.status,
            incident_date=claim.incident_date,
            declaration_date=claim.declaration_date,
            rejection_reason=claim.rejection_reason,
            events=[
                ClaimEventRow(
                    claim_id=claim.claim_id,
                    at=e.at,
                    actor=e.actor,
                    from_status=e.from_status.value if e.from_status is not None else None,
                    to_status=e.to_status.value,
                    action=e.action,
                    reason=e.reason,
                )
                for e in claim.timeline
            ],
        )
        session.add(row)
        created += 1

    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return 0
    return created


async def main() -> None:
    async with new_session() as session:
        created = await seed(session)
    await dispose_engine()
    print(f"seed: {created} claims created")


if __name__ == "__main__":
    asyncio.run(main())
