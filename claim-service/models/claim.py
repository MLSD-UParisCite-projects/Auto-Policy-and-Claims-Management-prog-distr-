from dataclasses import dataclass, field
from datetime import date
from typing import Any, Dict, List, Optional

from schemas.claim_schema import ClaimStatus


@dataclass
class Claim:
    """
    Modèle domaine Claim avec :
    - Constructeur simplifié à 4 arguments : Claim(claim_id, policy_id, description, claimed_amount)
    - Pattern @Builder via Claim.builder()
    """

    claim_id: Optional[str] = None
    policy_id: Optional[str] = None
    description: Optional[str] = None
    claimed_amount: float = 0.0

    approved_amount: float = 0.0
    at_fault: bool = False
    assessment_id: Optional[str] = None
    status: str = ClaimStatus.SUBMITTED.value
    incident_date: Optional[date] = None
    declaration_date: date = field(default_factory=date.today)
    rejection_reason: Optional[str] = None
    timeline: List[Any] = field(default_factory=list)

    @staticmethod
    def builder() -> "ClaimBuilder":
        return ClaimBuilder()

    def to_dict(self) -> Dict[str, Any]:
        return {
            "claimId": self.claim_id,
            "policyId": self.policy_id,
            "description": self.description,
            "claimedAmount": self.claimed_amount,
            "approvedAmount": self.approved_amount,
            "atFault": self.at_fault,
            "assessmentId": self.assessment_id,
            "status": self.status,
            "incidentDate": self.incident_date.isoformat() if self.incident_date else None,
            "declarationDate": self.declaration_date.isoformat() if self.declaration_date else None,
            "rejectionReason": self.rejection_reason,
            "timeline": [
                {
                    "at": e.at.isoformat(),
                    "actor": e.actor,
                    "from": e.from_status.value if e.from_status else None,
                    "to": e.to_status.value,
                    "action": e.action,
                    "reason": e.reason,
                }
                for e in self.timeline
            ],
        }


class ClaimBuilder:
    """Implémentation fluide du pattern @Builder pour Claim."""

    def __init__(self) -> None:
        self._claim = Claim()

    def claim_id(self, value: str) -> "ClaimBuilder":
        self._claim.claim_id = value
        return self

    def policy_id(self, value: str) -> "ClaimBuilder":
        self._claim.policy_id = value
        return self

    def description(self, value: str) -> "ClaimBuilder":
        self._claim.description = value
        return self

    def claimed_amount(self, value: float) -> "ClaimBuilder":
        self._claim.claimed_amount = value
        return self

    def approved_amount(self, value: float) -> "ClaimBuilder":
        self._claim.approved_amount = value
        return self

    def at_fault(self, value: bool) -> "ClaimBuilder":
        self._claim.at_fault = value
        return self

    def assessment_id(self, value: Optional[str]) -> "ClaimBuilder":
        self._claim.assessment_id = value
        return self

    def status(self, value: str) -> "ClaimBuilder":
        self._claim.status = value
        return self

    def incident_date(self, value: date) -> "ClaimBuilder":
        self._claim.incident_date = value
        return self

    def declaration_date(self, value: date) -> "ClaimBuilder":
        self._claim.declaration_date = value
        return self

    def rejection_reason(self, value: Optional[str]) -> "ClaimBuilder":
        self._claim.rejection_reason = value
        return self

    def timeline(self, value: List[Any]) -> "ClaimBuilder":
        self._claim.timeline = list(value)
        return self

    def build(self) -> Claim:
        return self._claim
