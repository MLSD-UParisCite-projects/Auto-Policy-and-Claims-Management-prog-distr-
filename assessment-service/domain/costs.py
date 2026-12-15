from typing import Dict, Iterable, Tuple

from schemas import CarPart, DamagedPart, RepairAction

CostRange = Tuple[float, float]

PART_COSTS: Dict[CarPart, Dict[str, CostRange]] = {
    CarPart.FRONT_BUMPER: {"paint": (150, 300), "repair": (200, 450), "replace": (400, 900)},
    CarPart.REAR_BUMPER: {"paint": (150, 300), "repair": (200, 450), "replace": (400, 900)},
    CarPart.HOOD: {"paint": (250, 450), "repair": (300, 600), "replace": (600, 1500)},
    CarPart.LEFT_DOOR: {"paint": (200, 400), "repair": (300, 650), "replace": (700, 1600)},
    CarPart.RIGHT_DOOR: {"paint": (200, 400), "repair": (300, 650), "replace": (700, 1600)},
    CarPart.WINDSHIELD: {"paint": (0, 0), "repair": (60, 150), "replace": (350, 1200)},
    CarPart.HEADLIGHT: {"paint": (0, 0), "repair": (80, 200), "replace": (250, 1200)},
    CarPart.TAILLIGHT: {"paint": (0, 0), "repair": (60, 150), "replace": (150, 600)},
    CarPart.MIRROR: {"paint": (80, 150), "repair": (80, 200), "replace": (150, 500)},
    CarPart.FENDER: {"paint": (180, 350), "repair": (250, 550), "replace": (450, 1100)},
    CarPart.WHEEL: {"paint": (100, 250), "repair": (120, 300), "replace": (200, 800)},
    CarPart.ROOF: {"paint": (400, 800), "repair": (500, 1500), "replace": (1500, 3500)},
    CarPart.OTHER: {"paint": (100, 300), "repair": (150, 500), "replace": (300, 1000)},
}

GLASS_PARTS = frozenset({CarPart.WINDSHIELD, CarPart.HEADLIGHT, CarPart.TAILLIGHT})


def part_cost(part: CarPart, action: RepairAction) -> CostRange:
    return PART_COSTS[CarPart(part)][action]


def estimate_cost(parts: Iterable[DamagedPart]) -> CostRange:
    low, high = 0.0, 0.0
    for damaged in parts:
        part_low, part_high = part_cost(damaged.part, damaged.action)
        low += part_low
        high += part_high
    return round(low, 2), round(high, 2)
