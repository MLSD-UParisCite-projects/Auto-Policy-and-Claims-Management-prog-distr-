import argparse
import asyncio
import json
import time
from pathlib import Path
from statistics import mean
from typing import Any, Dict, List

from ai import build_assessor
from core.settings import Settings
from domain.images import prepare_image, sniff_media_type

FIELDS = ("isVehiclePhoto", "overallSeverity", "consistentWithDescription", "needsHumanReview")


def _load_images(case_dir: Path, photos: List[str], max_side: int):
    images = []
    for name in photos:
        data = (case_dir / name).read_bytes()
        media_type = sniff_media_type(data)
        if media_type is None:
            raise SystemExit(f"{name}: not a JPEG, PNG or WebP image")
        images.append(prepare_image(data, media_type, max_side))
    return images


def _score(expected: Dict[str, Any], result: Dict[str, Any]) -> Dict[str, float]:
    scores = {field: float(result[field] == expected[field]) for field in FIELDS if field in expected}
    if "parts" in expected:
        want = set(expected["parts"])
        got = {part["part"] for part in result["damagedParts"]}
        scores["partsPrecision"] = len(want & got) / len(got) if got else float(not want)
        scores["partsRecall"] = len(want & got) / len(want) if want else float(not got)
    if "costRange" in expected:
        low, high = expected["costRange"]
        mid = (result["estimatedCostMinEur"] + result["estimatedCostMaxEur"]) / 2
        scores["costInRange"] = float(low <= mid <= high)
    return scores


async def run(cases_file: Path, settings: Settings) -> None:
    assessor = build_assessor(settings)
    cases = json.loads(cases_file.read_text())
    per_field: Dict[str, List[float]] = {}
    tokens_in, tokens_out, latencies, fallbacks = [], [], [], 0
    for case in cases:
        images = _load_images(cases_file.parent, case["photos"], settings.max_image_side)
        start = time.perf_counter()
        outcome = await assessor.assess(images, case["description"])
        latencies.append(time.perf_counter() - start)
        tokens_in.append(outcome.input_tokens)
        tokens_out.append(outcome.output_tokens)
        fallbacks += outcome.fallback_reason is not None
        result = outcome.assessment.model_dump(by_alias=True)
        scores = _score(case["expected"], result)
        for field, value in scores.items():
            per_field.setdefault(field, []).append(value)
        misses = ", ".join(f for f, v in scores.items() if v < 1) or "-"
        print(f"{case['id']:<28} model={outcome.model:<20} misses={misses} fallback={outcome.fallback_reason}")
    print(f"\nprovider={assessor.provider} cases={len(cases)} fallbacks={fallbacks}")
    for field, values in per_field.items():
        print(f"  {field:<28} {mean(values):6.1%}  (n={len(values)})")
    print(f"  avg input tokens   {mean(tokens_in):8.0f}")
    print(f"  avg output tokens  {mean(tokens_out):8.0f}")
    print(f"  avg latency        {mean(latencies):8.2f}s")


def main() -> None:
    parser = argparse.ArgumentParser(description="Score an AI provider against the labelled eval set.")
    parser.add_argument("--cases", type=Path, default=Path(__file__).resolve().parent.parent / "eval" / "cases.json")
    parser.add_argument("--mode", choices=["mock", "claude", "gemini"])
    parser.add_argument("--model")
    args = parser.parse_args()
    overrides: Dict[str, Any] = {}
    if args.mode:
        overrides["ai_mode"] = args.mode
    if args.model:
        overrides["claude_model" if (args.mode or Settings().ai_mode) == "claude" else "gemini_model"] = args.model
    asyncio.run(run(args.cases, Settings(**overrides)))


if __name__ == "__main__":
    main()
