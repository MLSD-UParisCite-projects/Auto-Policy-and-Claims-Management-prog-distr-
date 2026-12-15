from decimal import ROUND_DOWN, Decimal
from enum import Enum

CRM_START = Decimal("1.00")
CRM_MIN = Decimal("0.50")
CRM_MAX = Decimal("3.50")
CLAIM_FREE_YEAR_FACTOR = Decimal("0.95")
FULL_FAULT_FACTOR = Decimal("1.25")
PARTIAL_FAULT_FACTOR = Decimal("1.125")
CLAIM_FREE_YEARS_TO_RESET_MALUS = 2


class Responsibility(str, Enum):
    FULL = "full"
    PARTIAL = "partial"
    NONE = "none"


def _round_down(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_DOWN)


def _clamp(value: Decimal) -> Decimal:
    return max(CRM_MIN, min(CRM_MAX, value))


def apply_claim(crm: float, responsibility: Responsibility) -> float:
    factor = {
        Responsibility.FULL: FULL_FAULT_FACTOR,
        Responsibility.PARTIAL: PARTIAL_FAULT_FACTOR,
        Responsibility.NONE: Decimal("1"),
    }[responsibility]
    return float(_clamp(_round_down(Decimal(str(crm)) * factor)))


def annual_update(
    crm: float, full_claims: int = 0, partial_claims: int = 0, previous_claim_free_years: int = 0
) -> float:
    if full_claims < 0 or partial_claims < 0 or previous_claim_free_years < 0:
        raise ValueError("Les compteurs ne peuvent pas être négatifs.")

    value = Decimal(str(crm))
    if full_claims == 0 and partial_claims == 0:
        if previous_claim_free_years + 1 >= CLAIM_FREE_YEARS_TO_RESET_MALUS and value > CRM_START:
            return float(CRM_START)
        return float(_clamp(_round_down(value * CLAIM_FREE_YEAR_FACTOR)))

    value = value * FULL_FAULT_FACTOR**full_claims * PARTIAL_FAULT_FACTOR**partial_claims
    return float(_clamp(_round_down(value)))
