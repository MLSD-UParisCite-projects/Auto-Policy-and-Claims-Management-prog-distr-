from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import PolicyRow, utcnow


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
        rows = await self.session.exec(
            query.order_by(PolicyRow.policy_id).offset((page - 1) * size).limit(size)
        )
        return list(rows.all()), total

    async def add(self, row: PolicyRow) -> PolicyRow:
        self.session.add(row)
        await self.session.commit()
        await self.session.refresh(row)
        return row

    async def update(self, row: PolicyRow, values: Dict[str, Any]) -> PolicyRow:
        for key, value in values.items():
            setattr(row, key, value)
        row.version += 1
        row.updated_at = utcnow()
        self.session.add(row)
        await self.session.commit()
        await self.session.refresh(row)
        return row

    async def delete(self, row: PolicyRow) -> None:
        await self.session.delete(row)
        await self.session.commit()
