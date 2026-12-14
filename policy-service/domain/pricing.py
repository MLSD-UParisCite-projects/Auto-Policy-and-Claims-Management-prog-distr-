from dataclasses import dataclass
from typing import List

BASE_PREMIUM = {"TIERS": 380.0, "TOUS_RISQUES": 720.0}

YOUNG_DRIVER_AGE = 25
SENIOR_DRIVER_AGE = 70


@dataclass(frozen=True)
class QuoteInput:
    coverage_type: str
    vehicle_value: float
    vehicle_age: int
    driver_age: int
    bonus_malus: float


@dataclass(frozen=True)
class Factor:
    code: str
    label: str
    value: float
    impact: float


@dataclass(frozen=True)
class Quote:
    base: float
    premium: float
    factors: List[Factor]


def vehicle_value_factor(vehicle_value: float) -> float:
    return round(min(2.0, max(0.8, 0.8 + vehicle_value / 40_000)), 4)


def vehicle_age_factor(vehicle_age: int) -> float:
    return round(max(0.85, 1.10 - 0.025 * max(0, vehicle_age)), 4)


def driver_age_factor(driver_age: int) -> float:
    if driver_age < YOUNG_DRIVER_AGE:
        return 1.6
    if driver_age > SENIOR_DRIVER_AGE:
        return 1.2
    return 1.0


def compute_quote(data: QuoteInput) -> Quote:
    if data.coverage_type not in BASE_PREMIUM:
        raise ValueError(f"Type de couverture inconnu : {data.coverage_type}")

    base = BASE_PREMIUM[data.coverage_type]
    steps = [
        ("vehicle_value", "Valeur du véhicule", vehicle_value_factor(data.vehicle_value)),
        ("vehicle_age", "Âge du véhicule", vehicle_age_factor(data.vehicle_age)),
        ("driver_age", "Âge du conducteur", driver_age_factor(data.driver_age)),
        ("bonus_malus", "Bonus-malus (CRM)", data.bonus_malus),
    ]

    running = base
    factors: List[Factor] = []
    for code, label, value in steps:
        new_running = running * value
        factors.append(Factor(code, label, round(value, 4), round(new_running - running, 2) + 0.0))
        running = new_running

    premium = round(running, 2)
    last = factors[-1]
    adjusted = round(premium - base - sum(f.impact for f in factors[:-1]), 2) + 0.0
    factors[-1] = Factor(last.code, last.label, last.value, adjusted)
    return Quote(base=base, premium=premium, factors=factors)
