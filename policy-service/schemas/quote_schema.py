from datetime import date
from typing import List

from pydantic import Field, model_validator

from schemas.policy_schema import STRICT_FLOAT, CamelModel, CoverageType


class QuoteRequest(CamelModel):
    coverage_type: CoverageType = Field(..., examples=["TOUS_RISQUES"])
    vehicle_value: float = Field(
        ..., ge=0, le=500_000, **STRICT_FLOAT, description="Valeur du véhicule en euros", examples=[18000]
    )
    vehicle_year: int = Field(..., ge=1950, strict=True, examples=[2021])
    driver_age: int = Field(..., ge=18, le=100, strict=True, examples=[34])
    bonus_malus: float = Field(
        1.0, ge=0.5, le=3.5, **STRICT_FLOAT, description="Coefficient bonus-malus (0.50 à 3.50)", examples=[0.85]
    )

    @model_validator(mode="after")
    def check_vehicle_year(self):
        if self.vehicle_year > date.today().year + 1:
            raise ValueError("vehicleYear ne peut pas être dans le futur.")
        return self


class QuoteFactor(CamelModel):
    code: str
    label: str
    value: float
    impact: float = Field(..., description="Effet de ce facteur sur la prime, en euros")


class QuoteResponse(CamelModel):
    currency: str = "EUR"
    base: float
    premium: float
    breakdown: List[QuoteFactor]
