from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import DateTime
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class PolicyRow(SQLModel, table=True):
    __tablename__ = "policies"

    policy_id: str = Field(primary_key=True, max_length=64)
    client_id: Optional[str] = Field(default=None, index=True, max_length=64)
    client_name: Optional[str] = Field(default=None, max_length=200)
    vehicle_model: Optional[str] = Field(default=None, max_length=200)
    license_plate: Optional[str] = Field(default=None, index=True, max_length=32)
    premium_amount: float = 0.0
    status: str = Field(default="ACTIVE", index=True, max_length=16)
    coverage_type: Optional[str] = Field(default=None, max_length=32)
    coverage_limit: float = 0.0
    deductible: float = 0.0
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    vehicle_year: Optional[int] = None
    vehicle_value: Optional[float] = None
    driver_birth_date: Optional[date] = None
    bonus_malus: float = 1.0
    version: int = 1
    created_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
    updated_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
