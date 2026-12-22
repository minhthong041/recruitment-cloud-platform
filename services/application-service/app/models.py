"""Model SQLAlchemy của application_db, theo docs/db/application-db.md.

job_id, candidate_id, employer_id là tham chiếu logic sang service khác nên không có khóa ngoại.
Thay đổi model thì tạo migration mới: `alembic revision --autogenerate -m "<mô tả>"`.
"""

import enum
import uuid
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class ApplicationStatus(enum.StrEnum):
    PENDING = "Pending"
    REVIEWED = "Reviewed"
    INTERVIEWING = "Interviewing"
    APPROVED = "Approved"
    REJECTED = "Rejected"


# Một kiểu enum PostgreSQL `application_status` dùng chung cho cả hai bảng.
# values_callable để lưu giá trị ("Pending") thay vì tên hằng ("PENDING").
application_status = Enum(
    ApplicationStatus,
    name="application_status",
    values_callable=lambda e: [member.value for member in e],
)


class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (
        # Ứng viên chỉ nộp một lần vào mỗi tin, kể cả khi đã bị Rejected.
        UniqueConstraint("job_id", "candidate_id", name="uq_applications_job_candidate"),
        Index("ix_applications_employer_status", "employer_id", "status"),
        Index("ix_applications_candidate_applied_at", "candidate_id", "applied_at"),
        Index("ix_applications_employer_candidate", "employer_id", "candidate_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID]
    job_title: Mapped[str] = mapped_column(String(255))
    employer_id: Mapped[uuid.UUID]
    candidate_id: Mapped[uuid.UUID]
    candidate_email: Mapped[str] = mapped_column(String(100))
    candidate_name: Mapped[str] = mapped_column(String(255))
    cv_key: Mapped[str] = mapped_column(String(255))
    cover_letter: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ApplicationStatus] = mapped_column(
        application_status,
        default=ApplicationStatus.PENDING,
        server_default=ApplicationStatus.PENDING.value,
    )
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    history: Mapped[list["ApplicationStatusHistory"]] = relationship(
        back_populates="application",
        order_by="ApplicationStatusHistory.changed_at",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ApplicationStatusHistory(Base):
    """Lịch sử đổi trạng thái hồ sơ; dòng đầu tiên (lúc nộp) có old_status = NULL."""

    __tablename__ = "application_status_histories"
    __table_args__ = (
        Index("ix_status_histories_application_changed_at", "application_id", "changed_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("applications.id", ondelete="CASCADE")
    )
    old_status: Mapped[ApplicationStatus | None] = mapped_column(application_status)
    new_status: Mapped[ApplicationStatus] = mapped_column(application_status)
    changed_by: Mapped[uuid.UUID]
    note: Mapped[str | None] = mapped_column(Text)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    application: Mapped[Application] = relationship(back_populates="history")
