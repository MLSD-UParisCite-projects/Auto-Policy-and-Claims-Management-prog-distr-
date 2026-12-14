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


class InboxEventRow(SQLModel, table=True):
    __tablename__ = "inbox_events"

    event_id: str = Field(primary_key=True, max_length=128)
    event_type: str = Field(max_length=128)
    processed_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))


class PolicyHistoryRow(SQLModel, table=True):
    __tablename__ = "policy_history"

    id: Optional[int] = Field(default=None, primary_key=True)
    policy_id: str = Field(index=True, max_length=64)
    field: str = Field(max_length=64)
    old_value: str = Field(max_length=64)
    new_value: str = Field(max_length=64)
    reason: str = Field(max_length=500)
    claim_id: Optional[str] = Field(default=None, max_length=64)
    event_id: Optional[str] = Field(default=None, max_length=128)
    changed_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
