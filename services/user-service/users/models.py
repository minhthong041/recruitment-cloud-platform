"""Models của user_db, ánh xạ từ docs/db/user-db.md (ERD trên DrawSQL).

Tên bảng đặt bằng `db_table` cho khớp thiết kế. Đây không phải user của django.contrib.auth:
đăng nhập do Cognito lo, `users.id` chính là Cognito sub.
"""

from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Lower


class Role(models.Model):
    """Bản sao nhóm Cognito (candidate/employer) để truy vấn; nguồn gốc vẫn là Cognito group."""

    CANDIDATE = "candidate"
    EMPLOYER = "employer"

    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=50, unique=True)

    class Meta:
        db_table = "roles"
        ordering = ["id"]

    def __str__(self):
        return self.name


class User(models.Model):
    # Không có default: bản ghi được tạo từ claims của Cognito ở lần gọi GET /api/users/me đầu tiên.
    id = models.UUIDField(primary_key=True, editable=False, help_text="Cognito sub")
    role = models.ForeignKey(Role, on_delete=models.PROTECT, related_name="users")
    # Duy nhất không phân biệt hoa/thường: xem constraint uq_users_email_lower.
    email = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "users"
        ordering = ["-created_at"]
        constraints = [
            # Email đồng bộ từ claims Cognito và được chép sang hồ sơ ứng tuyển,
            # nên An@x.com và an@x.com phải là một. Index này cũng dùng cho tra cứu lower(email).
            models.UniqueConstraint(
                Lower("email"),
                name="uq_users_email_lower",
                violation_error_message="Email đã được dùng cho tài khoản khác.",
            ),
        ]

    def __str__(self):
        return self.email


class CandidateProfile(models.Model):
    user = models.OneToOneField(
        User, primary_key=True, on_delete=models.CASCADE, related_name="candidate_profile"
    )
    full_name = models.CharField(max_length=255)
    # Cột UNIQUE: bỏ trống phải lưu NULL (nhiều NULL không trùng nhau), không được lưu "".
    # blank=False để serializer DRF từ chối "", CHECK chặn thêm ở database.
    phone_number = models.CharField(max_length=20, unique=True, null=True)
    avatar_key = models.CharField(max_length=255, null=True, blank=True)
    experience_years = models.IntegerField(null=True, blank=True)
    bio = models.TextField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "candidate_profiles"
        constraints = [
            models.CheckConstraint(
                condition=~Q(phone_number=""),
                name="chk_candidate_phone_not_empty",
                violation_error_message="Số điện thoại trống phải là null, không phải chuỗi rỗng.",
            ),
            models.CheckConstraint(
                condition=Q(experience_years__isnull=True) | Q(experience_years__gte=0),
                name="chk_candidate_experience_years",
                violation_error_message="Số năm kinh nghiệm không được âm.",
            ),
        ]

    def __str__(self):
        return self.full_name


class CompanyProfile(models.Model):
    user = models.OneToOneField(
        User, primary_key=True, on_delete=models.CASCADE, related_name="company_profile"
    )
    company_name = models.CharField(max_length=255)
    description = models.TextField(null=True, blank=True)
    # Cột UNIQUE: giống phone_number, bỏ trống thì lưu NULL chứ không lưu "".
    website = models.CharField(max_length=255, unique=True, null=True)
    logo_key = models.CharField(max_length=255, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "company_profiles"
        constraints = [
            models.CheckConstraint(
                condition=~Q(website=""),
                name="chk_company_website_not_empty",
                violation_error_message="Website trống phải là null, không phải chuỗi rỗng.",
            ),
        ]

    def __str__(self):
        return self.company_name


class Province(models.Model):
    """Tỉnh/thành theo mã đơn vị hành chính chuẩn (cùng bộ dữ liệu với job_db)."""

    code = models.CharField(primary_key=True, max_length=10)
    name = models.CharField(max_length=50)

    class Meta:
        db_table = "provinces"
        ordering = ["code"]

    def __str__(self):
        return self.name


class Ward(models.Model):
    """Xã/phường/đặc khu (chính quyền 2 cấp, mã 5 chữ số của Cục Thống kê)."""

    code = models.CharField(primary_key=True, max_length=10)
    province = models.ForeignKey(
        Province, on_delete=models.PROTECT, db_column="province_code", related_name="wards"
    )
    name = models.CharField(max_length=50)

    class Meta:
        db_table = "wards"
        ordering = ["code"]

    def __str__(self):
        return self.name


class UserAddress(models.Model):
    id = models.AutoField(primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="addresses")
    ward = models.ForeignKey(
        Ward, on_delete=models.PROTECT, db_column="ward_code", related_name="addresses"
    )
    address_line_text1 = models.CharField(max_length=100)
    address_line_text2 = models.CharField(max_length=100, null=True, blank=True)
    full_address_text = models.CharField(max_length=255)

    class Meta:
        db_table = "user_addresses"
        ordering = ["id"]

    def __str__(self):
        return self.full_address_text


class WorkExperience(models.Model):
    id = models.AutoField(primary_key=True)
    candidate = models.ForeignKey(
        CandidateProfile,
        on_delete=models.CASCADE,
        db_column="user_id",
        related_name="work_experiences",
    )
    company_name = models.CharField(max_length=255)
    job_title = models.CharField(max_length=255)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    description = models.TextField(null=True, blank=True)

    class Meta:
        db_table = "work_experiences"
        ordering = ["-start_date", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(end_date__isnull=True) | Q(end_date__gte=F("start_date")),
                name="chk_work_experience_dates",
                violation_error_message="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
            ),
        ]

    def __str__(self):
        return f"{self.job_title} @ {self.company_name}"


class CandidateSkill(models.Model):
    # skill_id tham chiếu logic tới job_db.skills.id: không có FK vì Job Service sở hữu danh mục.
    pk = models.CompositePrimaryKey("candidate_id", "skill_id")
    # Cột đầu của khóa chính kép đã có index, không cần index riêng cho FK.
    candidate = models.ForeignKey(
        CandidateProfile, on_delete=models.CASCADE, related_name="skills", db_index=False
    )
    skill_id = models.IntegerField()
    years_of_experience = models.IntegerField(null=True, blank=True)

    class Meta:
        db_table = "candidate_skills"
        constraints = [
            models.CheckConstraint(
                condition=Q(years_of_experience__isnull=True) | Q(years_of_experience__gte=0),
                name="chk_candidate_skill_years",
                violation_error_message="Số năm kinh nghiệm không được âm.",
            ),
        ]

    def __str__(self):
        return f"{self.candidate_id}:{self.skill_id}"
