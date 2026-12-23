"""add priority and assessment jsonb snapshot to claims

Revision ID: 0003_add_triage_and_assessment
Revises: 0002_idempotency_and_seq
Create Date: 2026-12-23 14:55:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0003_add_triage_and_assessment"
down_revision: Union[str, Sequence[str], None] = "0002_idempotency_and_seq"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "claims",
        sa.Column("priority", sa.String(length=16), nullable=False, server_default="NORMAL"),
    )
    op.add_column(
        "claims",
        sa.Column(
            "assessment",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=True,
        ),
    )
    op.create_index("ix_claims_priority", "claims", ["priority"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_claims_priority", table_name="claims")
    op.drop_column("claims", "assessment")
    op.drop_column("claims", "priority")
