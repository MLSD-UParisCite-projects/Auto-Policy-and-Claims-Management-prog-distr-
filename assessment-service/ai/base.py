from dataclasses import dataclass
from typing import Optional, Protocol, Sequence

from domain.images import PreparedImage
from schemas import DamageAssessment


@dataclass(frozen=True)
class AssessmentOutcome:
    assessment: DamageAssessment
    provider: str
    model: str
    prompt_version: str
    input_tokens: int = 0
    output_tokens: int = 0
    fallback_reason: Optional[str] = None


class Assessor(Protocol):
    provider: str

    async def assess(self, images: Sequence[PreparedImage], description: str) -> AssessmentOutcome: ...
