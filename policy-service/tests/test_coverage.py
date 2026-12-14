from datetime import date

import pytest

from models.policy import Policy

from domain.coverage import coverage_reasons, payable_amount


def policy(**overrides):
    builder = Policy.builder().status("ACTIVE").start_date(date(2026, 1, 1)).end_date(date(2026, 12, 31))
    p = builder.build()
    for key, value in overrides.items():
        setattr(p, key, value)
    return p


def test_active_policy_in_period_is_covered():
    assert coverage_reasons(policy(), date(2026, 6, 1)) == []


def test_period_bounds_are_inclusive():
    assert coverage_reasons(policy(), date(2026, 1, 1)) == []
    assert coverage_reasons(policy(), date(2026, 12, 31)) == []


def test_inactive_policy():
    reasons = coverage_reasons(policy(status="SUSPENDED"), date(2026, 6, 1))
    assert len(reasons) == 1 and "SUSPENDED" in reasons[0]


def test_not_yet_in_effect():
    reasons = coverage_reasons(policy(), date(2025, 12, 31))
    assert len(reasons) == 1 and "pas encore en vigueur" in reasons[0]


def test_expired():
    reasons = coverage_reasons(policy(), date(2027, 1, 1))
    assert len(reasons) == 1 and "expiré" in reasons[0]


def test_missing_dates():
    reasons = coverage_reasons(policy(start_date=None), date(2026, 6, 1))
    assert len(reasons) == 1 and "dates" in reasons[0]


def test_several_reasons():
    assert len(coverage_reasons(policy(status="EXPIRED"), date(2027, 6, 1))) == 2


@pytest.mark.parametrize(
    "claimed, deductible, limit, expected",
    [
        (1300, 300, 25000, 1000),
        (200, 300, 25000, 0),
        (90000, 300, 25000, 25000),
        (90000, 300, 0, 89700),
        (1000.004, 0, 0, 1000.0),
    ],
)
def test_payable_amount(claimed, deductible, limit, expected):
    assert payable_amount(claimed, deductible, limit) == expected
