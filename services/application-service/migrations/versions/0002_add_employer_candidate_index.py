"""thêm index (employer_id, candidate_id) cho truy vấn kiểm tra quyền xem hồ sơ

Revision ID: 0002
Revises: 0001
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_applications_employer_candidate",
        "applications",
        ["employer_id", "candidate_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_applications_employer_candidate", table_name="applications")
