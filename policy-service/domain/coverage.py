from datetime import date
from typing import List, Optional, Protocol


class CoverageSubject(Protocol):
    status: str
    start_date: Optional[date]
    end_date: Optional[date]


def coverage_reasons(policy: CoverageSubject, on: date) -> List[str]:
    reasons: List[str] = []
    if policy.status != "ACTIVE":
        reasons.append(f"La police n'est pas active (statut : {policy.status}).")
    if not policy.start_date or not policy.end_date:
        reasons.append("Les dates de couverture de la police ne sont pas définies.")
    elif on < policy.start_date:
        reasons.append(f"La police n'est pas encore en vigueur (début : {policy.start_date.isoformat()}).")
    elif on > policy.end_date:
        reasons.append(f"La police a expiré (fin : {policy.end_date.isoformat()}).")
    return reasons


def payable_amount(claimed: float, deductible: float, limit: float) -> float:
    amount = max(0.0, claimed - deductible)
    if limit > 0:
        amount = min(amount, limit)
    return round(amount, 2)


def is_valid_identifier(value: object, max_length: int = 64) -> bool:
    return isinstance(value, str) and 0 < len(value) <= max_length and "\x00" not in value and bool(value.strip())
