"""Tạo bảng interviews (lịch phỏng vấn)

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MODES = ("Online", "Onsite")
STATUSES = ("Proposed", "Confirmed", "Declined", "Cancelled")

interview_mode = postgresql.ENUM(*MODES, name="interview_mode", create_type=False)
interview_status = postgresql.ENUM(*STATUSES, name="interview_status", create_type=False)


def upgrade() -> None:
    # SQL thuần để chạy được cả ở chế độ offline.
    for name, values in (("interview_mode", MODES), ("interview_status", STATUSES)):
        literal = ", ".join(f"'{v}'" for v in values)
        op.execute(f"CREATE TYPE {name} AS ENUM ({literal})")

    op.create_table(
        "interviews",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("application_id", sa.Uuid(), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("mode", interview_mode, nullable=False),
        sa.Column("location", sa.String(length=500), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", interview_status, server_default="Proposed", nullable=False),
        sa.Column("candidate_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["application_id"],
            ["applications.id"],
            name="interviews_application_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="interviews_pkey"),
        sa.CheckConstraint(
            "duration_minutes BETWEEN 15 AND 480", name="ck_interviews_duration_minutes"
        ),
    )
    op.create_index("ix_interviews_application_id", "interviews", ["application_id"])
    op.create_index(
        "uq_interviews_application_active",
        "interviews",
        ["application_id"],
        unique=True,
        postgresql_where=sa.text("status <> 'Cancelled'"),
    )


def downgrade() -> None:
    op.drop_index("uq_interviews_application_active", table_name="interviews")
    op.drop_index("ix_interviews_application_id", table_name="interviews")
    op.drop_table("interviews")
    op.execute("DROP TYPE interview_status")
    op.execute("DROP TYPE interview_mode")
