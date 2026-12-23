import re
from datetime import date, datetime
from enum import Enum
from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _iso_date_only(value: Any) -> Any:
    if isinstance(value, date):
        return value
    if isinstance(value, str) and ISO_DATE.fullmatch(value):
        return value
    raise ValueError("Date attendue au format AAAA-MM-JJ.")


IsoDate = Annotated[date, BeforeValidator(_iso_date_only)]
STRICT_FLOAT: Dict[str, Any] = {"strict": True, "allow_inf_nan": False}
NO_NUL = r"^[^\x00]*$"
MAX_AMOUNT = 10_000_000


class ClaimStatus(str, Enum):
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    INFO_REQUESTED = "INFO_REQUESTED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PAID = "PAID"


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
        use_enum_values=True,
    )


class ClaimEventResponse(CamelModel):
    at: datetime
    actor: str
    from_status: Optional[ClaimStatus] = Field(None, alias="from")
    to_status: ClaimStatus = Field(..., alias="to")
    action: str
    reason: Optional[str] = None


class ClaimFields(CamelModel):
    policy_id: str = Field(..., min_length=1, max_length=64, pattern=NO_NUL, examples=["POL-2026-001"])
    incident_date: IsoDate = Field(..., examples=["2026-03-15"])
    description: str = Field(
        ...,
        min_length=10,
        max_length=2000,
        pattern=NO_NUL,
        examples=["Accrochage pare-chocs avant sur parking"],
    )
    claimed_amount: float = Field(
        ...,
        gt=0,
        le=MAX_AMOUNT,
        **STRICT_FLOAT,
        description="Montant réclamé (> 0)",
        examples=[1200.0],
    )
    at_fault: bool = Field(
        ...,
        strict=True,
        description="Indique si l'assuré est responsable du sinistre",
        examples=[False],
    )
    assessment_id: Optional[str] = Field(None, min_length=1, max_length=64, pattern=NO_NUL, examples=["ASM-2026-001"])

    @model_validator(mode="after")
    def check_incident_date(self) -> "ClaimFields":
        if self.incident_date > date.today():
            raise ValueError("incidentDate ne peut pas être dans le futur.")
        return self


class ClaimCreate(ClaimFields):
    pass


class ClaimUpdate(ClaimFields):
    pass


class ClaimResponse(CamelModel):
    claim_id: str
    policy_id: str
    client_id: Optional[str] = None
    description: str
    claimed_amount: float
    approved_amount: float
    at_fault: bool
    assessment_id: Optional[str] = None
    priority: Literal["NORMAL", "HIGH"] = "NORMAL"
    assessment: Optional[Dict[str, Any]] = None
    status: ClaimStatus
    incident_date: date
    declaration_date: date
    rejection_reason: Optional[str] = None
    version: int = 1
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    timeline: List[ClaimEventResponse] = Field(default_factory=list)


class ClaimWithPolicyResponse(ClaimResponse):
    policy: Optional[Dict[str, Any]] = None


class TransitionRequest(CamelModel):
    action: Literal["approve", "reject", "request_info", "provide_info", "mark_paid"]
    reason: Optional[str] = Field(None, max_length=1000, pattern=NO_NUL)


class DailyClaimCount(CamelModel):
    day: date
    total: int
    by_status: Dict[str, int] = Field(default_factory=dict)


class ClaimStats(CamelModel):
    total: int
    count_by_status: Dict[str, int]
    stp_rate: float = Field(description="Part des sinistres approuvés automatiquement (STP)")
    avg_cycle_hours: float = Field(description="Durée moyenne en heures entre soumission et décision finale")
    approved_total: float = Field(description="Somme des montants approuvés/payés (EUR)")
    last_30_days: List[DailyClaimCount] = Field(default_factory=list)
