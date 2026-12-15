from dataclasses import replace
from datetime import date, datetime

import joblib
import numpy as np
import pytest

from fraud.features import FEATURES, NEUTRAL_AI_RATIO, ClaimContext, ai_is_usable, build_features
from fraud.score import FraudScorer, level_for, load_scorer, red_flags
from fraud.train import ANOMALY_SHARE, N_CLAIMS, generate_dataset, save, train
from schemas import FraudLevel
from tests.test_assessor import base


@pytest.fixture(scope="module")
def scorer():
    return FraudScorer(train())


CLEAN = ClaimContext(
    policy_id="POL-2026-000001",
    claimed_amount=800,
    coverage_limit=15000,
    policy_start=date(2024, 1, 10),
    incident_date=date(2026, 12, 10),
    declared_at=datetime(2026, 12, 12, 14, 30),
)


def ai(**overrides):
    values = {"estimated_cost_min_eur": 600, "estimated_cost_max_eur": 1000}
    values.update(overrides)
    return base(**values)


def flags(context=CLEAN, assessment=None, usable=True):
    return red_flags(context, assessment or ai(), usable)


def test_clean_claim_has_no_flags_and_low_score(scorer):
    assert flags() == []
    result = scorer.score(CLEAN, ai())
    assert result.level == "LOW"
    assert result.reasons == []
    assert result.score < 0.3


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"policy_start": date(2026, 12, 1)}, "9 jour(s) après la souscription"),
        ({"policy_start": date(2027, 1, 1)}, "antérieur à la date de début du contrat"),
        ({"claimed_amount": 12500}, "83 % du plafond"),
        ({"declared_at": datetime(2027, 1, 20, 10)}, "41 jours après les faits"),
    ],
)
def test_each_claim_rule_fires(change, expected):
    reasons = flags(replace(CLEAN, **change))
    assert any(expected in reason for reason in reasons), reasons


def test_rules_at_thresholds_do_not_fire():
    at_limits = replace(
        CLEAN,
        policy_start=date(2026, 11, 25),
        claimed_amount=12000,
        declared_at=datetime(2027, 1, 9, 10),
    )
    assert flags(at_limits, ai(estimated_cost_max_eur=6000)) == []


def test_inconsistency_rule_fires_with_first_detail():
    reasons = flags(assessment=ai(inconsistencies=["dégâts à l'avant, description à l'arrière"]))
    assert reasons == ["Les photos ne correspondent pas à la description : dégâts à l'avant, description à l'arrière"]
    assert flags(assessment=ai(consistent_with_description=False)) == [
        "Les photos ne correspondent pas à la description."
    ]


def test_overclaim_rule_fires():
    reasons = flags(replace(CLEAN, claimed_amount=2500))
    assert reasons == ["Montant réclamé (2 500 €) supérieur au double de l'estimation maximale des photos (1 000 €)."]


def test_non_vehicle_photo_rule_fires():
    assert flags(assessment=ai(is_vehicle_photo=False), usable=False) == ["Les photos ne montrent pas de véhicule."]


def test_ai_rules_are_skipped_when_ai_is_unusable():
    inconsistent = ai(inconsistencies=["x"], estimated_cost_max_eur=10)
    assert flags(replace(CLEAN, claimed_amount=5000), inconsistent, usable=False) == []


@pytest.mark.parametrize(
    ("assessment", "fallback", "usable"),
    [
        (ai(), None, True),
        (ai(), "refusal", False),
        (ai(is_vehicle_photo=False), None, False),
        (ai(estimated_cost_min_eur=0, estimated_cost_max_eur=0), None, False),
        (None, None, False),
    ],
)
def test_ai_usability(assessment, fallback, usable):
    assert ai_is_usable(assessment, fallback) is usable


def test_features_are_built_from_context_and_ai():
    features = build_features(CLEAN, ai(), True)
    assert list(features) == list(FEATURES)
    assert features == {
        "claimedToCoverageRatio": 0.0533,
        "daysSincePolicyStart": 1065.0,
        "reportingDelayDays": 2.0,
        "claimsLast12Months": 0.0,
        "aiCostToClaimedRatio": 1.0,
        "aiInconsistencyCount": 0.0,
        "declarationHour": 14.0,
    }
    assert build_features(CLEAN, ai(), False)["aiCostToClaimedRatio"] == NEUTRAL_AI_RATIO
    assert build_features(CLEAN, ai(consistent_with_description=False), True)["aiInconsistencyCount"] == 1


def test_score_combines_ml_and_rules(scorer):
    context = replace(CLEAN, policy_start=date(2026, 12, 5), declared_at=datetime(2027, 1, 30, 3))
    result = scorer.score(context, ai())
    assert len(result.reasons) == 2
    assert (
        result.score == round(0.6 * result.ml_score + 0.4 * 0.5, 3)
        or abs(result.score - (0.6 * result.ml_score + 0.4 * 0.5)) < 0.001
    )
    assert result.model_version == "isoforest-2026-12-v1"


def test_rules_part_is_capped_at_four_flags(scorer):
    worst = replace(
        CLEAN,
        policy_start=date(2027, 1, 1),
        claimed_amount=14900,
        declared_at=datetime(2027, 3, 1, 3),
        claims_last_12_months=4,
    )
    result = scorer.score(worst, ai(is_vehicle_photo=False))
    assert len(result.reasons) == 4
    assert result.level == "HIGH"
    assert result.score == pytest.approx(0.6 * result.ml_score + 0.4, abs=0.001)


def test_suspicious_claim_scores_higher_than_clean(scorer):
    suspicious = replace(CLEAN, claimed_amount=13000, declared_at=datetime(2027, 2, 20, 3), claims_last_12_months=3)
    assert scorer.score(suspicious, ai()).ml_score > scorer.score(CLEAN, ai()).ml_score + 0.3


def test_score_is_deterministic():
    first = FraudScorer(train()).score(CLEAN, ai())
    second = FraudScorer(train()).score(CLEAN, ai())
    assert first == second


def test_top_features_explain_the_largest_deviations(scorer):
    late = replace(CLEAN, declared_at=datetime(2027, 2, 20, 14, 30))
    top = scorer.score(late, ai()).top_features
    assert len(top) == 3
    assert top[0].name == "reportingDelayDays"
    assert top[0].value == 72
    assert top[0].typical == scorer.bundle["medians"]["reportingDelayDays"]
    assert [t.deviation for t in top] == sorted((t.deviation for t in top), reverse=True)


@pytest.mark.parametrize(
    ("score", "level"), [(0, FraudLevel.LOW), (0.299, FraudLevel.LOW), (0.3, FraudLevel.MEDIUM), (0.7, FraudLevel.HIGH)]
)
def test_levels(score, level):
    assert level_for(score) == level


def test_dataset_is_fixed_and_shaped():
    data = generate_dataset()
    assert data.shape == (N_CLAIMS, len(FEATURES))
    assert np.array_equal(data, generate_dataset())
    assert not np.array_equal(data, generate_dataset(seed=7))
    assert (data[:, 0] > 0.6).mean() < ANOMALY_SHARE * 2


def test_load_scorer_trains_when_missing_then_reuses(tmp_path):
    path = tmp_path / "model.joblib"
    first = load_scorer(path)
    assert path.exists()
    assert load_scorer(path).score(CLEAN, ai()) == first.score(CLEAN, ai())


def test_load_scorer_retrains_on_other_sklearn_version(tmp_path):
    path = tmp_path / "model.joblib"
    bundle = train()
    bundle["sklearn"] = "0.0.1"
    save(bundle, path)
    load_scorer(path)
    assert joblib.load(path)["sklearn"] != "0.0.1"


def test_load_scorer_works_when_model_cannot_be_saved(tmp_path):
    scorer = load_scorer(tmp_path / "missing-dir" / "model.joblib")
    assert scorer.score(CLEAN, ai()).level == "LOW"


def test_scorer_rejects_model_with_other_features():
    bundle = train()
    bundle["features"] = ["x"]
    with pytest.raises(ValueError):
        FraudScorer(bundle)
