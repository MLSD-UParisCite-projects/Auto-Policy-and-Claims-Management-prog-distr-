from datetime import date, datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional

from pydantic import Field

from auth.users import CamelModel


class PolicyStatus(str, Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    EXPIRED = "EXPIRED"


class CoverageType(str, Enum):
    TIERS = "TIERS"
    TOUS_RISQUES = "TOUS_RISQUES"


class ClaimStatus(str, Enum):
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    INFO_REQUESTED = "INFO_REQUESTED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PAID = "PAID"


class PolicyResponse(CamelModel):
    policy_id: str
    client_id: Optional[str] = None
    client_name: Optional[str] = None
    vehicle_model: Optional[str] = None
    license_plate: Optional[str] = None
    premium_amount: float = 0.0
    status: PolicyStatus = PolicyStatus.ACTIVE
    coverage_type: Optional[CoverageType] = None
    coverage_limit: float = 0.0
    deductible: float = 0.0
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    vehicle_year: Optional[int] = None
    vehicle_value: Optional[float] = None
    driver_birth_date: Optional[date] = None
    bonus_malus: float = 1.0
    version: int = 1
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class PolicyPageResponse(CamelModel):
    items: List[PolicyResponse]
    total: int
    page: int
    size: int


class PolicyHistoryEntryResponse(CamelModel):
    field: str
    old_value: str
    new_value: str
    reason: str
    claim_id: Optional[str] = None
    changed_at: datetime


class QuoteRequest(CamelModel):
    coverage_type: CoverageType
    vehicle_value: float = Field(..., ge=0)
    vehicle_year: int = Field(..., ge=1950)
    driver_birth_date: date
    bonus_malus: float = Field(1.0, ge=0.5, le=3.5)


class QuoteBreakdownItem(CamelModel):
    factor: str
    value: Any
    impact_eur: float


class QuoteResponse(CamelModel):
    premium: float
    breakdown: List[QuoteBreakdownItem] = Field(default_factory=list)


class CoverageStatsResponse(CamelModel):
    count: int
    premiums_total: float


class PolicyStatsResponse(CamelModel):
    total: int
    count_by_status: Dict[str, int]
    premiums_total: float
    avg_bonus_malus: float
    by_coverage: Dict[str, CoverageStatsResponse] = Field(default_factory=dict)


class ClaimEventItem(CamelModel):
    at: datetime
    actor: str
    from_status: Optional[ClaimStatus] = Field(None, alias="from")
    to_status: ClaimStatus = Field(..., alias="to")
    action: str
    reason: Optional[str] = None


class ClaimCreateRequest(CamelModel):
    policy_id: str
    incident_date: date
    description: str
    claimed_amount: float
    at_fault: bool
    assessment_id: Optional[str] = None


class TransitionRequest(CamelModel):
    action: Literal["approve", "reject", "request_info", "provide_info", "mark_paid"]
    reason: Optional[str] = None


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
    timeline: List[ClaimEventItem] = Field(default_factory=list)


class DailyClaimCountResponse(CamelModel):
    day: date
    total: int
    by_status: Dict[str, int] = Field(default_factory=dict)


class ClaimStatsResponse(CamelModel):
    total: int
    count_by_status: Dict[str, int]
    stp_rate: float
    avg_cycle_hours: float
    approved_total: float
    last_30_days: List[DailyClaimCountResponse] = Field(default_factory=list)


class AssessmentSummaryResponse(CamelModel):
    assessment_id: str
    severity: str
    cost_min: float
    cost_max: float
    ai_consistent: bool
    needs_human_review: bool
    fraud_score: float
    fraud_level: str
    reasons: List[str] = Field(default_factory=list)
    summary: str


class DashboardKpisResponse(CamelModel):
    policies: PolicyStatsResponse
    claims: ClaimStatsResponse
    loss_ratio: float = Field(description="Ratio sinistres/primes (approvedTotal / premiumsTotal)")
