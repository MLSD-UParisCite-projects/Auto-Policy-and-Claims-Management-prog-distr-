import pytest
from hypothesis import given
from hypothesis import strategies as st

from domain.pricing import (
    QuoteInput,
    compute_quote,
    driver_age_factor,
    vehicle_age_factor,
    vehicle_value_factor,
)

coverages = st.sampled_from(["TIERS", "TOUS_RISQUES"])
values = st.floats(min_value=0, max_value=500_000, allow_nan=False)
vehicle_ages = st.integers(min_value=0, max_value=80)
driver_ages = st.integers(min_value=18, max_value=100)
crms = st.decimals(min_value="0.50", max_value="3.50", places=2).map(float)


def quote(**overrides):
    data = {
        "coverage_type": "TOUS_RISQUES",
        "vehicle_value": 18_000,
        "vehicle_age": 5,
        "driver_age": 34,
        "bonus_malus": 1.0,
    }
    data.update(overrides)
    return compute_quote(QuoteInput(**data))


def test_reference_quote():
    q = quote()
    assert q.base == 720.0
    assert q.premium == round(720 * 1.25 * 0.975 * 1.0 * 1.0, 2)
    assert [f.code for f in q.factors] == ["vehicle_value", "vehicle_age", "driver_age", "bonus_malus"]


def test_breakdown_adds_up_exactly():
    q = quote(vehicle_value=23_456, vehicle_age=3, driver_age=22, bonus_malus=0.68)
    assert round(q.base + sum(f.impact for f in q.factors), 2) == q.premium


def test_neutral_factor_has_no_negative_zero():
    q = quote(vehicle_value=6_000, vehicle_age=14, driver_age=21, bonus_malus=1.0)
    assert all(str(f.impact) != "-0.0" for f in q.factors)


def test_vehicle_value_factor_bounds():
    assert vehicle_value_factor(0) == 0.8
    assert vehicle_value_factor(20_000) == 1.3
    assert vehicle_value_factor(1_000_000) == 2.0


def test_vehicle_age_factor():
    assert vehicle_age_factor(0) == 1.10
    assert vehicle_age_factor(10) == 0.85
    assert vehicle_age_factor(30) == 0.85


def test_driver_age_factor():
    assert driver_age_factor(20) == 1.6
    assert driver_age_factor(25) == 1.0
    assert driver_age_factor(70) == 1.0
    assert driver_age_factor(71) == 1.2


def test_young_driver_pays_more():
    assert quote(driver_age=20).premium > quote(driver_age=40).premium


def test_tous_risques_costs_more_than_tiers():
    assert quote(coverage_type="TOUS_RISQUES").premium > quote(coverage_type="TIERS").premium


def test_unknown_coverage_is_rejected():
    with pytest.raises(ValueError):
        quote(coverage_type="LUXE")


@given(coverages, values, vehicle_ages, driver_ages, crms)
def test_premium_is_always_positive(coverage, value, vehicle_age, driver_age, crm):
    q = compute_quote(QuoteInput(coverage, value, vehicle_age, driver_age, crm))
    assert q.premium > 0
    assert round(q.base + sum(f.impact for f in q.factors), 2) == q.premium


@given(coverages, values, vehicle_ages, driver_ages, crms, crms)
def test_premium_grows_with_bonus_malus(coverage, value, vehicle_age, driver_age, crm_a, crm_b):
    low, high = sorted((crm_a, crm_b))
    assert (
        compute_quote(QuoteInput(coverage, value, vehicle_age, driver_age, low)).premium
        <= compute_quote(QuoteInput(coverage, value, vehicle_age, driver_age, high)).premium
    )


@given(coverages, values, values, vehicle_ages, driver_ages, crms)
def test_premium_grows_with_vehicle_value(coverage, value_a, value_b, vehicle_age, driver_age, crm):
    low, high = sorted((value_a, value_b))
    assert (
        compute_quote(QuoteInput(coverage, low, vehicle_age, driver_age, crm)).premium
        <= compute_quote(QuoteInput(coverage, high, vehicle_age, driver_age, crm)).premium
    )
