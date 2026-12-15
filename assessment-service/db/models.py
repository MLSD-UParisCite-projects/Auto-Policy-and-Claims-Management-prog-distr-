import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

JsonColumn = JSON().with_variant(JSONB(), "postgresql")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AssessmentRow(SQLModel, table=True):
    __tablename__ = "assessments"

    id: uuid.UUID = Field(primary_key=True)
    policy_id: Optional[str] = Field(default=None, index=True, max_length=64)
    client_id: Optional[str] = Field(default=None, index=True, max_length=64)
    created_at: datetime = Field(default_factory=utcnow, sa_type=DateTime(timezone=True))
    description: str = Field(sa_column=Column(Text, nullable=False))
    provider: str = Field(max_length=32)
    model: str = Field(max_length=100)
    prompt_version: str = Field(max_length=32)
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    fallback_reason: Optional[str] = Field(default=None, max_length=100)
    assessment: Dict[str, Any] = Field(sa_column=Column(JsonColumn, nullable=False))
    fraud: Optional[Dict[str, Any]] = Field(default=None, sa_column=Column(JsonColumn, nullable=True))


class PhotoRow(SQLModel, table=True):
    __tablename__ = "photos"
    __table_args__ = (UniqueConstraint("assessment_id", "n"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    assessment_id: uuid.UUID = Field(
        sa_column=Column(ForeignKey("assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    )
    n: int
    path: str = Field(max_length=200)
    media_type: str = Field(max_length=32)
    sha256: str = Field(index=True, max_length=64)
    size_bytes: int
    width: int
    height: int
