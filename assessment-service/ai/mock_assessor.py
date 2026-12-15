import hashlib
import unicodedata
from typing import List, Sequence, Tuple

from ai.base import AssessmentOutcome
from ai.prompts import PROMPT_VERSION
from domain.assessment import normalize, worst_severity
from domain.costs import GLASS_PARTS, estimate_cost
from domain.images import PreparedImage
from schemas import CarPart, DamageAssessment, DamagedPart, RepairAction, Severity

KEYWORDS: List[Tuple[Tuple[str, ...], Tuple[CarPart, ...]]] = [
    (("pare-brise", "parebrise", "windshield", "windscreen"), (CarPart.WINDSHIELD,)),
    (("retroviseur", "mirror"), (CarPart.MIRROR,)),
    (("capot", "hood"), (CarPart.HOOD,)),
    (("avant", "front"), (CarPart.FRONT_BUMPER, CarPart.HEADLIGHT)),
    (("arriere", "rear", "coffre"), (CarPart.REAR_BUMPER, CarPart.TAILLIGHT)),
    (("aile", "fender"), (CarPart.FENDER,)),
    (("roue", "jante", "pneu", "wheel", "tire"), (CarPart.WHEEL,)),
    (("toit", "roof", "grele", "hail"), (CarPart.ROOF,)),
]
DOOR_WORDS = ("portiere", "porte", "door")
RIGHT_WORDS = ("droite", "droit", "right")
MINOR_WORDS = ("rayure", "eraflure", "leger", "legere", "scratch", "minor")
SEVERE_WORDS = ("violent", "grave", "detruit", "enfonce", "severe", "totaled")
FALLBACK_PARTS = [CarPart.FRONT_BUMPER, CarPart.REAR_BUMPER, CarPart.LEFT_DOOR, CarPart.RIGHT_DOOR, CarPart.FENDER]

PART_LABELS = {
    CarPart.FRONT_BUMPER: "pare-chocs avant",
    CarPart.REAR_BUMPER: "pare-chocs arrière",
    CarPart.HOOD: "capot",
    CarPart.LEFT_DOOR: "portière gauche",
    CarPart.RIGHT_DOOR: "portière droite",
    CarPart.WINDSHIELD: "pare-brise",
    CarPart.HEADLIGHT: "phare",
    CarPart.TAILLIGHT: "feu arrière",
    CarPart.MIRROR: "rétroviseur",
    CarPart.FENDER: "aile",
    CarPart.WHEEL: "roue",
    CarPart.ROOF: "toit",
    CarPart.OTHER: "autre élément",
}
SEVERITY_LABELS = {Severity.MINOR: "légers", Severity.MODERATE: "modérés", Severity.SEVERE: "importants"}


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _has_any(text: str, words: Sequence[str]) -> bool:
    return any(word in text for word in words)


def _parts_from_text(text: str, seed: int) -> List[CarPart]:
    parts: List[CarPart] = []
    for words, found in KEYWORDS:
        if _has_any(text, words):
            parts.extend(p for p in found if p not in parts)
    if _has_any(text, DOOR_WORDS):
        parts.append(CarPart.RIGHT_DOOR if _has_any(text, RIGHT_WORDS) else CarPart.LEFT_DOOR)
    if not parts:
        parts.append(FALLBACK_PARTS[seed % len(FALLBACK_PARTS)])
    return parts


def _severity(text: str, seed: int) -> Severity:
    if _has_any(text, SEVERE_WORDS):
        return Severity.SEVERE
    if _has_any(text, MINOR_WORDS):
        return Severity.MINOR
    return [Severity.MINOR, Severity.MODERATE, Severity.SEVERE][(seed >> 8) % 3]


def _action(part: CarPart, severity: Severity) -> RepairAction:
    if part in GLASS_PARTS:
        return "repair" if severity == Severity.MINOR else "replace"
    return {Severity.MINOR: "paint", Severity.MODERATE: "repair", Severity.SEVERE: "replace"}[severity]


def _seed(images: Sequence[PreparedImage], description: str) -> int:
    digest = hashlib.sha256(description.encode())
    for image in images:
        digest.update(image.sha256.encode())
    return int.from_bytes(digest.digest()[:8], "big")


class MockAssessor:
    provider = "mock"

    async def assess(self, images: Sequence[PreparedImage], description: str) -> AssessmentOutcome:
        seed = _seed(images, description)
        text = _fold(description)
        severity = _severity(text, seed)
        parts = [
            DamagedPart(part=p, severity=severity, action=_action(p, severity)) for p in _parts_from_text(text, seed)
        ]
        low, high = estimate_cost(parts)
        issues = sorted({issue for image in images for issue in image.quality_issues})
        overall = worst_severity(p.severity for p in parts)
        labels = ", ".join(PART_LABELS[CarPart(p.part)] for p in parts)
        assessment = DamageAssessment(
            is_vehicle_photo=True,
            damaged_parts=parts,
            overall_severity=overall,
            estimated_cost_min_eur=low,
            estimated_cost_max_eur=high,
            consistent_with_description=True,
            inconsistencies=[],
            image_quality_issues=issues,
            confidence=0.6 + (seed % 35) / 100 - 0.1 * len(issues),
            needs_human_review=overall == Severity.SEVERE or bool(issues),
            summary=f"Dégâts {SEVERITY_LABELS[overall]} sur : {labels}. Coût estimé entre {low:.0f} € et {high:.0f} €.",
        )
        return AssessmentOutcome(normalize(assessment), self.provider, "mock", PROMPT_VERSION)
