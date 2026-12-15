from enum import Enum
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

NO_NUL = r"^[^\x00]*$"


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, use_enum_values=True)


class Severity(str, Enum):
    MINOR = "minor"
    MODERATE = "moderate"
    SEVERE = "severe"


class CarPart(str, Enum):
    FRONT_BUMPER = "front_bumper"
    REAR_BUMPER = "rear_bumper"
    HOOD = "hood"
    LEFT_DOOR = "left_door"
    RIGHT_DOOR = "right_door"
    WINDSHIELD = "windshield"
    HEADLIGHT = "headlight"
    TAILLIGHT = "taillight"
    MIRROR = "mirror"
    FENDER = "fender"
    WHEEL = "wheel"
    ROOF = "roof"
    OTHER = "other"


RepairAction = Literal["repair", "replace", "paint"]


class DamagedPart(CamelModel):
    part: CarPart
    severity: Severity
    action: RepairAction


class DamageAssessment(CamelModel):
    is_vehicle_photo: bool
    damaged_parts: List[DamagedPart]
    overall_severity: Severity
    estimated_cost_min_eur: float
    estimated_cost_max_eur: float
    consistent_with_description: bool
    inconsistencies: List[str]
    image_quality_issues: List[str]
    confidence: float
    needs_human_review: bool
    summary: str


class AiAudit(CamelModel):
    provider: str
    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    latency_ms: float
    fallback_reason: Optional[str] = None


class AssessmentResponse(CamelModel):
    assessment_id: UUID
    status: Literal["COMPLETED"]
    assessment: DamageAssessment
    ai: AiAudit
