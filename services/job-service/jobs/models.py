"""Models của job_db, ánh xạ từ docs/db/job-db.md (ERD trên DrawSQL).

Tên bảng đặt bằng `db_table` cho khớp thiết kế. Các phần DrawSQL không biểu diễn được
(cột `jobs.search_vector` + index GIN) nằm trong migration 0002, chỉ chạy trên PostgreSQL.
"""

import uuid

from django.db import models
from django.db.models import Q


class Province(models.Model):
    """Tỉnh/thành theo mã đơn vị hành chính chuẩn (dùng chung bộ dữ liệu với user_db)."""

    code = models.CharField(primary_key=True, max_length=10)
    name = models.CharField(max_length=50, unique=True)

    class Meta:
        db_table = "provinces"
        ordering = ["code"]

    def __str__(self):
        return self.name


class Currency(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=50)
    code = models.CharField(max_length=10, unique=True)

    class Meta:
        db_table = "currencies"
        ordering = ["id"]
        verbose_name_plural = "currencies"

    def __str__(self):
        return self.code


class WorkModel(models.Model):
    """Hình thức làm việc: onsite, remote, hybrid."""

    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=20, unique=True)

    class Meta:
        db_table = "work_models"
        ordering = ["id"]

    def __str__(self):
        return self.name


class Skill(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=50, unique=True)
    slug = models.SlugField(max_length=50, unique=True)

    class Meta:
        db_table = "skills"
        ordering = ["name"]

    def __str__(self):
        return self.name


class JobStatus(models.TextChoices):
    DRAFT = "Draft"
    PENDING = "Pending"
    OPEN = "Open"
    CLOSED = "Closed"
    REMOVED = "Removed"  # quản trị viên gỡ vì vi phạm; không mở lại được


class EmploymentType(models.TextChoices):
    FULL_TIME = "FullTime"
    PART_TIME = "PartTime"
    INTERNSHIP = "Internship"


class Job(models.Model):
    Status = JobStatus
    EmploymentType = EmploymentType

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    employer_id = models.UUIDField(db_index=True, help_text="Cognito sub của nhà tuyển dụng")
    title = models.CharField(max_length=255)
    description = models.TextField()
    requirements = models.TextField()
    salary_min = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    salary_max = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    currency = models.ForeignKey(
        Currency, on_delete=models.PROTECT, null=True, blank=True, related_name="jobs"
    )
    work_model = models.ForeignKey(WorkModel, on_delete=models.PROTECT, related_name="jobs")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    rejection_reason = models.TextField(null=True, blank=True)
    removed_reason = models.TextField(null=True, blank=True, help_text="Lý do admin gỡ tin")
    removed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True, null=True)
    province = models.ForeignKey(
        Province, on_delete=models.PROTECT, db_column="province_code", related_name="jobs"
    )
    deadline = models.DateField(null=True, blank=True)
    # Bản sao từ User Service lúc tạo/sửa tin, để trang danh sách không phải gọi User Service.
    company_name = models.CharField(max_length=255)
    company_logo_key = models.CharField(max_length=255, null=True, blank=True)
    employment_type = models.CharField(max_length=20, choices=EmploymentType.choices)
    skills = models.ManyToManyField(Skill, through="JobSkill", related_name="jobs", blank=True)

    class Meta:
        db_table = "jobs"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "created_at"], name="idx_jobs_status_created")]
        constraints = [
            models.CheckConstraint(
                condition=Q(salary_min__isnull=True)
                | Q(salary_max__isnull=True)
                | Q(salary_min__lte=models.F("salary_max")),
                name="chk_jobs_salary_range",
                violation_error_message="Lương tối thiểu phải nhỏ hơn hoặc bằng lương tối đa.",
            ),
            models.CheckConstraint(
                condition=(Q(salary_min__isnull=True) & Q(salary_max__isnull=True))
                | Q(currency__isnull=False),
                name="chk_jobs_salary_currency",
                violation_error_message="Có mức lương thì phải chọn tiền tệ.",
            ),
            # Django không tạo enum PostgreSQL; CHECK giữ cho cột chỉ nhận giá trị hợp lệ.
            models.CheckConstraint(
                condition=Q(status__in=JobStatus.values),
                name="chk_jobs_status",
            ),
            models.CheckConstraint(
                condition=Q(employment_type__in=EmploymentType.values),
                name="chk_jobs_employment_type",
            ),
        ]

    def __str__(self):
        return self.title


class JobSkill(models.Model):
    pk = models.CompositePrimaryKey("job_id", "skill_id")
    job = models.ForeignKey(Job, on_delete=models.CASCADE)
    skill = models.ForeignKey(Skill, on_delete=models.PROTECT)

    class Meta:
        db_table = "job_skills"

    def __str__(self):
        return f"{self.job_id}:{self.skill_id}"
