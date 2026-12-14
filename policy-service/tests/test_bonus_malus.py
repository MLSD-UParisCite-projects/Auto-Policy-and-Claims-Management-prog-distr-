import pytest
from hypothesis import given
from hypothesis import strategies as st

from domain.bonus_malus import Responsibility, annual_update, apply_claim

crm_values = st.decimals(min_value="0.50", max_value="3.50", places=2).map(float)
events = st.lists(
    st.one_of(
        st.sampled_from(list(Responsibility)).map(lambda r: ("claim", r)),
        st.integers(min_value=0, max_value=5).map(lambda y: ("year", y)),
    ),
    max_size=40,
)


def test_new_driver_starts_at_one_and_gets_five_percent_bonus():
    assert annual_update(1.00) == 0.95


def test_bonus_is_rounded_down():
    assert annual_update(0.95) == 0.90
    assert annual_update(0.90) == 0.85


def test_reaching_the_minimum_takes_thirteen_years():
    crm = 1.00
    for _ in range(12):
        crm = annual_update(crm)
    assert crm > 0.50
    assert annual_update(crm) == 0.50
    assert annual_update(0.50) == 0.50


def test_full_fault_claim_adds_twenty_five_percent():
    assert apply_claim(1.00, Responsibility.FULL) == 1.25
    assert annual_update(1.00, full_claims=1) == 1.25


def test_partial_fault_claim_is_rounded_down():
    assert apply_claim(1.00, Responsibility.PARTIAL) == 1.12
    assert annual_update(0.50, partial_claims=1) == 0.56


def test_no_fault_claim_changes_nothing():
    assert apply_claim(0.85, Responsibility.NONE) == 0.85


def test_two_full_fault_claims_in_one_year():
    assert annual_update(1.00, full_claims=2) == 1.56


def test_malus_is_capped():
    assert annual_update(3.00, full_claims=3) == 3.50


def test_malus_drops_to_one_after_two_claim_free_years():
    assert annual_update(1.56, previous_claim_free_years=0) == 1.48
    assert annual_update(1.48, previous_claim_free_years=1) == 1.00


def test_bonus_is_not_reset_by_claim_free_years():
    assert annual_update(0.80, previous_claim_free_years=5) == 0.76


def test_negative_counters_are_rejected():
    with pytest.raises(ValueError):
        annual_update(1.0, full_claims=-1)


@given(crm=crm_values, history=events)
def test_crm_always_stays_between_bounds(crm, history):
    for kind, value in history:
        crm = apply_claim(crm, value) if kind == "claim" else annual_update(crm, previous_claim_free_years=value)
        assert 0.50 <= crm <= 3.50
        assert round(crm, 2) == crm


@given(crm=crm_values)
def test_at_fault_claim_never_lowers_crm(crm):
    assert apply_claim(crm, Responsibility.FULL) >= crm
    assert apply_claim(crm, Responsibility.PARTIAL) >= crm


@given(crm=crm_values, years=st.integers(min_value=0, max_value=10))
def test_claim_free_year_never_raises_crm(crm, years):
    assert annual_update(crm, previous_claim_free_years=years) <= crm
