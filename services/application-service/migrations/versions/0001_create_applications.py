"""Tạo bảng applications và application_status_histories

Revision ID: 0001
Revises:
Create Date: 2026-11-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATUSES = ("Pending", "Reviewed", "Interviewing", "Approved", "Rejected")

# create_type=False: kiểu enum được tạo một lần ở upgrade(), hai bảng chỉ dùng lại.
application_status = postgresql.ENUM(*STATUSES, name="application_status", create_type=False)


def upgrade() -> None:
    # Dùng SQL thuần để chạy được cả ở chế độ offline (`alembic upgrade head --sql`).
    values = ", ".join(f"'{status}'" for status in STATUSES)
    op.execute(f"CREATE TYPE application_status AS ENUM ({values})")

    op.create_table(
        "applications",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("job_title", sa.String(length=255), nullable=False),
        sa.Column("employer_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_email", sa.String(length=100), nullable=False),
        sa.Column("candidate_name", sa.String(length=255), nullable=False),
        sa.Column("cv_key", sa.String(length=255), nullable=False),
        sa.Column("cover_letter", sa.Text(), nullable=True),
        sa.Column("status", application_status, server_default="Pending", nullable=False),
        sa.Column(
            "applied_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="applications_pkey"),
        sa.UniqueConstraint("job_id", "candidate_id", name="uq_applications_job_candidate"),
    )
    op.create_index(
        "ix_applications_employer_status", "applications", ["employer_id", "status"]
    )
    op.create_index(
        "ix_applications_candidate_applied_at", "applications", ["candidate_id", "applied_at"]
    )

    op.create_table(
        "application_status_histories",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("application_id", sa.Uuid(), nullable=False),
        sa.Column("old_status", application_status, nullable=True),
        sa.Column("new_status", application_status, nullable=False),
        sa.Column("changed_by", sa.Uuid(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["application_id"],
            ["applications.id"],
            name="application_status_histories_application_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="application_status_histories_pkey"),
    )
    op.create_index(
        "ix_status_histories_application_changed_at",
        "application_status_histories",
        ["application_id", "changed_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_status_histories_application_changed_at", table_name="application_status_histories"
    )
    op.drop_table("application_status_histories")
    op.drop_index("ix_applications_candidate_applied_at", table_name="applications")
    op.drop_index("ix_applications_employer_status", table_name="applications")
    op.drop_table("applications")
    op.execute("DROP TYPE application_status")
