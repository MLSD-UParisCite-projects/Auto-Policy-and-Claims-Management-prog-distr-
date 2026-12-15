from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, update
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import PolicyHistoryRow, PolicyRow, utcnow


class PolicyRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, policy_id: str) -> Optional[PolicyRow]:
        return await self.session.get(PolicyRow, policy_id)

    async def list(
        self,
        status: Optional[str] = None,
        client_id: Optional[str] = None,
        page: int = 1,
        size: int = 20,
    ) -> Tuple[List[PolicyRow], int]:
        query = select(PolicyRow)
        if status:
            query = query.where(PolicyRow.status == status)
        if client_id:
            query = query.where(PolicyRow.client_id == client_id)

        total = (await self.session.exec(select(func.count()).select_from(query.subquery()))).one()
        rows = await self.session.exec(query.order_by(PolicyRow.policy_id).offset((page - 1) * size).limit(size))
        return list(rows.all()), total

    async def stats(self) -> Dict[str, Any]:
        by_status = (await self.session.exec(select(PolicyRow.status, func.count()).group_by(PolicyRow.status))).all()
        by_coverage = (
            await self.session.exec(
                select(PolicyRow.coverage_type, func.count(), func.coalesce(func.sum(PolicyRow.premium_amount), 0.0))
                .where(PolicyRow.status == "ACTIVE")
                .group_by(PolicyRow.coverage_type)
            )
        ).all()
        avg_bonus_malus = (await self.session.exec(select(func.avg(PolicyRow.bonus_malus)))).one()
        return {"by_status": by_status, "by_coverage": by_coverage, "avg_bonus_malus": avg_bonus_malus}

    async def history(self, policy_id: str) -> List[PolicyHistoryRow]:
        rows = await self.session.exec(
            select(PolicyHistoryRow)
            .where(PolicyHistoryRow.policy_id == policy_id)
            .order_by(PolicyHistoryRow.changed_at.desc(), PolicyHistoryRow.id.desc())
        )
        return list(rows.all())

    async def add(self, row: PolicyRow) -> PolicyRow:
        self.session.add(row)
        await self.session.commit()
        await self.session.refresh(row)
        return row

    async def update_if_version(
        self, policy_id: str, expected_version: int, values: Dict[str, Any]
    ) -> Optional[PolicyRow]:
        statement = (
            update(PolicyRow)
            .where(PolicyRow.policy_id == policy_id, PolicyRow.version == expected_version)
            .values(**values, version=PolicyRow.version + 1, updated_at=utcnow())
        )
        result = await self.session.exec(statement)
        await self.session.commit()
        if result.rowcount != 1:
            return None
        return await self.session.get(PolicyRow, policy_id, populate_existing=True)

    async def delete(self, row: PolicyRow) -> None:
        await self.session.delete(row)
        await self.session.commit()
