import asyncio
from dataclasses import asdict
from datetime import date
from typing import List

from sqlalchemy.exc import IntegrityError
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import PolicyRow
from db.session import dispose_engine, get_engine
from models.policy import Policy


def demo_policies() -> List[Policy]:
    return [
        Policy.builder()
        .policy_id("POL-2026-001")
        .client_name("Jean Dupont")
        .vehicle_model("Peugeot 208")
        .premium_amount(550.0)
        .client_id("CLI-001")
        .license_plate("AB-123-CD")
        .status("ACTIVE")
        .coverage_type("TOUS_RISQUES")
        .coverage_limit(25000.0)
        .deductible(300.0)
        .start_date(date(2026, 1, 1))
        .end_date(date(2026, 12, 31))
        .vehicle_year(2021)
        .vehicle_value(18000.0)
        .driver_birth_date(date(1992, 4, 17))
        .bonus_malus(0.85)
        .build(),
        Policy("POL-2026-002", "Marie Martin", "Renault Clio V", 420.0),
    ]


async def seed(session: AsyncSession) -> int:
    missing = [p for p in demo_policies() if await session.get(PolicyRow, p.policy_id) is None]
    session.add_all(PolicyRow(**asdict(p)) for p in missing)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return 0
    return len(missing)


async def main() -> None:
    async with AsyncSession(get_engine(), expire_on_commit=False) as session:
        created = await seed(session)
    await dispose_engine()
    print(f"seed: {created} policies created")


if __name__ == "__main__":
    asyncio.run(main())
