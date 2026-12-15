import asyncio
from pathlib import Path

from core.settings import Settings
from scripts.eval import _score, run

CASES = Path(__file__).resolve().parent.parent / "eval" / "cases.json"


def result(**overrides):
    values = {
        "isVehiclePhoto": True,
        "overallSeverity": "minor",
        "consistentWithDescription": True,
        "needsHumanReview": False,
        "damagedParts": [{"part": "hood"}, {"part": "fender"}],
        "estimatedCostMinEur": 400,
        "estimatedCostMaxEur": 800,
    }
    values.update(overrides)
    return values


def test_score_fields_parts_and_cost():
    expected = {"isVehiclePhoto": True, "overallSeverity": "severe", "parts": ["hood"], "costRange": [500, 700]}
    scores = _score(expected, result())
    assert scores == {
        "isVehiclePhoto": 1.0,
        "overallSeverity": 0.0,
        "partsPrecision": 0.5,
        "partsRecall": 1.0,
        "costInRange": 1.0,
    }


def test_score_empty_parts():
    assert _score({"parts": []}, result(damagedParts=[]))["partsPrecision"] == 1.0
    assert _score({"parts": []}, result())["partsRecall"] == 0.0


def test_eval_runs_on_the_shipped_cases_with_mock(capsys):
    asyncio.run(run(CASES, Settings(ai_mode="mock")))
    out = capsys.readouterr().out
    assert "not-a-vehicle" in out
    assert "provider=mock cases=1" in out
