import uuid
from dataclasses import dataclass
from typing import List, Optional, Sequence

from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import AssessmentRow, PhotoRow


@dataclass(frozen=True)
class PhotoReuse:
    n: int
    assessment_id: uuid.UUID
    policy_id: str


class AssessmentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, assessment: AssessmentRow, photos: Sequence[PhotoRow]) -> None:
        self.session.add(assessment)
        await self.session.flush()
        self.session.add_all(photos)
        await self.session.commit()

    async def get(self, assessment_id: uuid.UUID) -> Optional[AssessmentRow]:
        return await self.session.get(AssessmentRow, assessment_id)

    async def photo(self, assessment_id: uuid.UUID, n: int) -> Optional[PhotoRow]:
        statement = select(PhotoRow).where(PhotoRow.assessment_id == assessment_id, PhotoRow.n == n)
        return (await self.session.exec(statement)).first()

    async def photo_count(self, assessment_id: uuid.UUID) -> int:
        statement = select(PhotoRow.id).where(PhotoRow.assessment_id == assessment_id)
        return len((await self.session.exec(statement)).all())

    async def reused_photos(self, hashes: Sequence[str], policy_id: str) -> List[PhotoReuse]:
        if not hashes:
            return []
        statement = (
            select(PhotoRow.sha256, AssessmentRow.id, AssessmentRow.policy_id)
            .join(AssessmentRow, AssessmentRow.id == PhotoRow.assessment_id)
            .where(col(PhotoRow.sha256).in_(list(hashes)))
            .where(col(AssessmentRow.policy_id).is_not(None))
            .where(AssessmentRow.policy_id != policy_id)
            .order_by(col(AssessmentRow.created_at))
        )
        first_use = {}
        for sha256, assessment_id, other_policy in (await self.session.exec(statement)).all():
            first_use.setdefault(sha256, (assessment_id, other_policy))
        return [PhotoReuse(n, *first_use[sha256]) for n, sha256 in enumerate(hashes, start=1) if sha256 in first_use]
