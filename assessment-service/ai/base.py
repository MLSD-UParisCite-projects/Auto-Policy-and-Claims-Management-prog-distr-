from typing import Protocol, Sequence

from domain.images import PreparedImage
from schemas import DamageAssessment


class Assessor(Protocol):
    model_name: str

    async def assess(self, images: Sequence[PreparedImage], description: str) -> DamageAssessment: ...
