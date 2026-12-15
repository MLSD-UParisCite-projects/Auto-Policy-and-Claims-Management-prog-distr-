from datetime import date, datetime
from enum import Enum
from typing import Annotated, Any, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict
from pydantic.alias_generators import to_camel

NO_NUL = r"^[^\x00]*$"


def _iso_date_only(value: Any) -> Any:
    if isinstance(value, date) or (isinstance(value, str) and len(value) == 10 and value[4] == "-" and value[7] == "-"):
        return value
    raise ValueError("date attendue au format AAAA-MM-JJ")


IsoDate = Annotated[date, BeforeValidator(_iso_date_only)]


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


class FraudLevel(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


class TopFeature(CamelModel):
    name: str
    value: float
    typical: float
    deviation: float


class FraudAssessment(CamelModel):
    score: float
    level: FraudLevel
    ml_score: float
    reasons: List[str]
    top_features: List[TopFeature]
    model_version: str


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
    fraud: Optional[FraudAssessment] = None
    ai: AiAudit


class AssessmentDetails(CamelModel):
    assessment: DamageAssessment
    fraud: Optional[FraudAssessment] = None
    ai: AiAudit


class AssessmentSummary(CamelModel):
    assessment_id: UUID
    policy_id: Optional[str] = None
    client_id: Optional[str] = None
    created_at: datetime
    severity: Severity
    cost_min: float
    cost_max: float
    ai_consistent: bool
    needs_human_review: bool
    fraud_score: Optional[float] = None
    fraud_level: Optional[FraudLevel] = None
    reasons: List[str]
    summary: str
    photo_count: int
    details: AssessmentDetails
