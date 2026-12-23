import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import JSON, Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, Relationship, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ClaimRow(SQLModel, table=True):
    __tablename__ = "claims"

    claim_id: str = Field(primary_key=True, max_length=64)
    policy_id: str = Field(index=True, max_length=64)
    client_id: Optional[str] = Field(default=None, index=True, max_length=64)
    description: str = Field(max_length=2000)
    claimed_amount: float = 0.0
    approved_amount: float = 0.0
    at_fault: bool = False
    assessment_id: Optional[str] = Field(default=None, max_length=64)
    priority: str = Field(default="NORMAL", index=True, max_length=16)
    assessment: Optional[Dict[str, Any]] = Field(
        default=None, sa_column=Column(JSON().with_variant(JSONB(), "postgresql"), nullable=True)
    )
    status: str = Field(default="SUBMITTED", index=True, max_length=32)
    incident_date: date
    declaration_date: date
    rejection_reason: Optional[str] = Field(default=None, max_length=1000)
    version: int = 1
    created_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
    updated_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))

    events: List["ClaimEventRow"] = Relationship(
        back_populates="claim",
        sa_relationship_kwargs={
            "cascade": "all, delete-orphan",
            "order_by": "ClaimEventRow.id",
        },
    )


class ClaimEventRow(SQLModel, table=True):
    __tablename__ = "claim_events"

    id: Optional[int] = Field(default=None, primary_key=True)
    claim_id: str = Field(
        sa_column=Column(String(64), ForeignKey("claims.claim_id", ondelete="CASCADE"), nullable=False, index=True)
    )
    at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
    actor: str = Field(max_length=128)
    from_status: Optional[str] = Field(default=None, max_length=32)
    to_status: str = Field(max_length=32)
    action: str = Field(max_length=64)
    reason: Optional[str] = Field(default=None, max_length=1000)

    claim: Optional[ClaimRow] = Relationship(back_populates="events")


class OutboxRow(SQLModel, table=True):
    __tablename__ = "outbox"

    id: str = Field(default_factory=lambda: str(uuid.uuid4()), primary_key=True, max_length=64)
    type: str = Field(max_length=128)
    subject: str = Field(max_length=128)
    payload: Dict[str, Any] = Field(sa_column=Column(JSON().with_variant(JSONB(), "postgresql"), nullable=False))
    created_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True), index=True)
    published_at: Optional[datetime] = Field(default=None, sa_type=DateTime(timezone=True), index=True)


class IdempotencyKeyRow(SQLModel, table=True):
    __tablename__ = "idempotency_keys"

    key: str = Field(primary_key=True, max_length=128)
    request_hash: str = Field(max_length=64)
    status_code: int
    response_json: Dict[str, Any] = Field(sa_column=Column(JSON().with_variant(JSONB(), "postgresql"), nullable=False))
    created_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True), index=True)
