import asyncio
import math

import pytest

from ai import MockAssessor
from domain.assessment import normalize, worst_severity
from domain.costs import PART_COSTS, estimate_cost
from domain.images import PreparedImage
from schemas import CarPart, DamageAssessment, DamagedPart, Severity


def image(sha="a" * 64, issues=()):
    return PreparedImage(data=b"x", media_type="image/jpeg", width=800, height=600, sha256=sha, quality_issues=issues)


def assess(description, images=None):
    return asyncio.run(MockAssessor().assess(images or [image()], description)).assessment


def parts(result):
    return [p.part for p in result.damaged_parts]


def test_mock_is_deterministic():
    assert assess("Choc à l'avant").model_dump() == assess("Choc à l'avant").model_dump()


def test_mock_depends_on_photos():
    results = {assess("rien", [image(sha=str(i) * 64)]).model_dump_json() for i in range(10)}
    assert len(results) > 1


def test_mock_reads_keywords_without_accents():
    assert parts(assess("Choc à l'arrière, feu cassé")) == ["rear_bumper", "taillight"]
    assert parts(assess("Pare-brise fissuré")) == ["windshield"]
    assert parts(assess("Rayure sur la PORTIÈRE DROITE")) == ["right_door"]
    assert parts(assess("scratch on the door")) == ["left_door"]


def test_mock_severity_and_actions():
    minor = assess("Légère rayure sur le capot")
    assert minor.overall_severity == "minor"
    assert minor.damaged_parts[0].action == "paint"
    severe = assess("Choc violent à l'avant")
    assert severe.overall_severity == "severe"
    assert {p.action for p in severe.damaged_parts} == {"replace"}
    assert severe.needs_human_review


def test_glass_is_repaired_or_replaced_never_painted():
    assert assess("petit impact léger sur le pare-brise").damaged_parts[0].action == "repair"
    assert assess("pare-brise détruit").damaged_parts[0].action == "replace"


def test_mock_cost_matches_reference_table():
    result = assess("Légère rayure sur le capot")
    assert (result.estimated_cost_min_eur, result.estimated_cost_max_eur) == PART_COSTS[CarPart.HOOD]["paint"]
    assert "capot" in result.summary


def test_mock_reports_quality_issues_and_review():
    result = assess("rien", [image(issues=("too_dark",)), image(issues=("low_resolution", "too_dark"))])
    assert result.image_quality_issues == ["low_resolution", "too_dark"]
    assert result.needs_human_review


@pytest.mark.parametrize("description", ["", "x", "Choc à l'avant", "🚗💥", "a" * 2000])
def test_mock_output_is_always_valid(description):
    result = assess(description)
    DamageAssessment.model_validate(result.model_dump())
    assert result.damaged_parts
    assert 0 <= result.confidence <= 1
    assert 0 <= result.estimated_cost_min_eur <= result.estimated_cost_max_eur


def test_mock_outcome_metadata():
    outcome = asyncio.run(MockAssessor().assess([image()], "x"))
    assert (outcome.provider, outcome.model, outcome.fallback_reason) == ("mock", "mock", None)


def base(**overrides):
    values = dict(
        is_vehicle_photo=True,
        damaged_parts=[],
        overall_severity="minor",
        estimated_cost_min_eur=100,
        estimated_cost_max_eur=200,
        consistent_with_description=True,
        inconsistencies=[],
        image_quality_issues=[],
        confidence=0.9,
        needs_human_review=False,
        summary="ok",
    )
    values.update(overrides)
    return DamageAssessment(**values)


def test_normalize_keeps_a_clean_assessment():
    assert normalize(base()) == base()


@pytest.mark.parametrize(("raw", "expected"), [(1.7, 1.0), (-0.2, 0.0), (math.nan, 0.0), (0.876, 0.88)])
def test_normalize_clamps_confidence(raw, expected):
    assert normalize(base(confidence=raw)).confidence == expected


def test_normalize_orders_and_cleans_costs():
    result = normalize(base(estimated_cost_min_eur=900.456, estimated_cost_max_eur=100))
    assert (result.estimated_cost_min_eur, result.estimated_cost_max_eur) == (100, 900.46)
    result = normalize(base(estimated_cost_min_eur=-5, estimated_cost_max_eur=math.inf))
    assert (result.estimated_cost_min_eur, result.estimated_cost_max_eur) == (0, 0)


@pytest.mark.parametrize(
    "overrides",
    [{"is_vehicle_photo": False}, {"confidence": 0.5}, {"consistent_with_description": False}],
)
def test_normalize_forces_review(overrides):
    assert normalize(base(**overrides)).needs_human_review


def test_inconsistencies_mark_description_inconsistent():
    result = normalize(base(inconsistencies=["dégâts à l'avant, description à l'arrière"]))
    assert result.needs_human_review
    assert not result.consistent_with_description


def test_worst_severity_and_cost_sum():
    assert worst_severity([]) == Severity.MINOR
    assert worst_severity(["minor", "severe", "moderate"]) == Severity.SEVERE
    damaged = [
        DamagedPart(part="hood", severity="minor", action="paint"),
        DamagedPart(part="wheel", severity="minor", action="replace"),
    ]
    assert estimate_cost(damaged) == (450, 1250)


def test_cost_table_is_complete_and_ordered():
    for part in CarPart:
        for action in ("paint", "repair", "replace"):
            low, high = PART_COSTS[part][action]
            assert 0 <= low <= high
