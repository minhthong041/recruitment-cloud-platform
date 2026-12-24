"""Serializer cho API job-service (docs/openapi/job-service.yaml)."""

from django.utils import timezone
from rest_framework import serializers

from .models import Currency, EmploymentType, Job, JobStatus, Province, Skill, WorkModel

MAX_SKILLS = 20
MAX_ID = 2**31 - 1  # skills.id là int4 (AutoField); lớn hơn thì PostgreSQL báo lỗi 500

# Chuyển trạng thái hợp lệ của tin (đứng yên cùng trạng thái không phải là chuyển).
ALLOWED_TRANSITIONS = {
    JobStatus.DRAFT: {JobStatus.PENDING},
    JobStatus.PENDING: {JobStatus.DRAFT},  # chủ tin rút lại để sửa; duyệt là việc của admin
    JobStatus.OPEN: {JobStatus.CLOSED},
    JobStatus.CLOSED: set(),
    JobStatus.REMOVED: set(),
}


def today():
    """Ngày hôm nay theo giờ Việt Nam (TIME_ZONE của settings)."""
    return timezone.localdate()


# ---------- Đầu ra ----------


class SkillSerializer(serializers.ModelSerializer):
    class Meta:
        model = Skill
        fields = ["id", "name", "slug"]


class ProvinceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Province
        fields = ["code", "name"]


class CurrencySerializer(serializers.ModelSerializer):
    class Meta:
        model = Currency
        fields = ["id", "code", "name"]


class WorkModelSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkModel
        fields = ["id", "name"]


class JobSummarySerializer(serializers.ModelSerializer):
    """Dạng rút gọn dùng trong danh sách (không có `description`, `requirements`)."""

    province = ProvinceSerializer(read_only=True)
    currency = serializers.SlugRelatedField(slug_field="code", read_only=True)
    work_model = serializers.SlugRelatedField(slug_field="name", read_only=True)
    skills = SkillSerializer(many=True, read_only=True)

    class Meta:
        model = Job
        fields = [
            "id",
            "employer_id",
            "title",
            "salary_min",
            "salary_max",
            "currency",
            "work_model",
            "employment_type",
            "status",
            "rejection_reason",
            "removed_reason",
            "province",
            "deadline",
            "company_name",
            "company_logo_key",
            "skills",
            "created_at",
        ]


class JobSerializer(JobSummarySerializer):
    class Meta(JobSummarySerializer.Meta):
        fields = [*JobSummarySerializer.Meta.fields, "description", "requirements", "updated_at"]


class AdminJobSerializer(JobSummarySerializer):
    """`JobSummary` kèm thời điểm gỡ, cho trang kiểm duyệt tin của quản trị viên."""

    class Meta(JobSummarySerializer.Meta):
        fields = [
            *JobSummarySerializer.Meta.fields,
            "removed_at",
            "description",
            "requirements",
            "updated_at",
        ]


# ---------- Tham số lọc của GET /api/jobs ----------


JOB_ORDERINGS = ["newest", "relevance", "salary_desc"]


class JobFilterSerializer(serializers.Serializer):
    province_code = serializers.CharField(required=False, allow_blank=True)
    skills = serializers.CharField(required=False, allow_blank=True)
    work_model = serializers.CharField(required=False, allow_blank=True)
    employment_type = serializers.ChoiceField(
        choices=EmploymentType.choices, required=False, allow_blank=True
    )
    salary_min = serializers.DecimalField(
        max_digits=15, decimal_places=2, min_value=0, required=False, allow_null=True
    )
    currency = serializers.CharField(required=False, allow_blank=True)
    employer_id = serializers.UUIDField(required=False)
    q = serializers.CharField(required=False, allow_blank=True, max_length=200)
    ordering = serializers.ChoiceField(choices=JOB_ORDERINGS, required=False, allow_blank=True)

    def validate_skills(self, value):
        """Chuỗi slug phân tách bằng dấu phẩy → danh sách slug viết thường, bỏ phần tử rỗng."""
        return [slug.strip().lower() for slug in value.split(",") if slug.strip()]


class MyJobFilterSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=JobStatus.choices, required=False, allow_blank=True)


class AdminJobFilterSerializer(MyJobFilterSerializer):
    q = serializers.CharField(required=False, allow_blank=True, max_length=200)


class JobRemoveSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000, trim_whitespace=True)


class JobReviewSerializer(serializers.Serializer):
    """`updated_at` của bản admin đang xem, để không duyệt nhầm bản chủ tin vừa sửa."""

    updated_at = serializers.DateTimeField(allow_null=True)


class JobRejectSerializer(JobReviewSerializer, JobRemoveSerializer):
    pass


class InternalJobFilterSerializer(serializers.Serializer):
    limit = serializers.IntegerField(required=False, min_value=1, max_value=500, default=200)


class InternalOpenJobSerializer(JobSummarySerializer):
    """`JobSummary` (đủ để Recommendation hiển thị thẻ việc) kèm `skill_ids` để chấm điểm."""

    skill_ids = serializers.SerializerMethodField()

    class Meta(JobSummarySerializer.Meta):
        fields = [*JobSummarySerializer.Meta.fields, "skill_ids"]

    def get_skill_ids(self, job):
        # Dùng prefetch (`skills.all()`), không gọi `.order_by()` để không phát sinh thêm truy vấn.
        return sorted(skill.id for skill in job.skills.all())


# ---------- Đầu vào của POST /api/jobs và PATCH /api/jobs/{id} ----------


class JobWriteSerializer(serializers.Serializer):
    """Tạo tin (mọi trường bắt buộc phải có) hoặc sửa một phần (`partial=True`, có `instance`).

    Sau khi kiểm tra, `validated_data` chứa đối tượng thật: `currency` (Currency hoặc None),
    `work_model`, `province` và `skill_ids` đã được xác nhận tồn tại.
    """

    title = serializers.CharField(max_length=255)
    description = serializers.CharField()
    requirements = serializers.CharField()
    salary_min = serializers.DecimalField(
        max_digits=15, decimal_places=2, min_value=0, allow_null=True, required=False
    )
    salary_max = serializers.DecimalField(
        max_digits=15, decimal_places=2, min_value=0, allow_null=True, required=False
    )
    currency = serializers.CharField(allow_null=True, required=False)
    work_model = serializers.CharField()
    employment_type = serializers.ChoiceField(choices=EmploymentType.choices)
    province_code = serializers.CharField()
    deadline = serializers.DateField(allow_null=True, required=False)
    skill_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=MAX_ID),
        max_length=MAX_SKILLS,
        required=False,
    )
    status = serializers.ChoiceField(choices=JobStatus.choices, required=False)

    # --- Từng trường ---

    def validate_currency(self, value):
        if value is None:
            return None
        try:
            return Currency.objects.get(code=value)
        except Currency.DoesNotExist:
            raise serializers.ValidationError(f"Tiền tệ {value} không có trong danh mục.") from None

    def validate_work_model(self, value):
        try:
            return WorkModel.objects.get(name=value)
        except WorkModel.DoesNotExist:
            raise serializers.ValidationError(
                f"Hình thức làm việc {value} không có trong danh mục."
            ) from None

    def validate_province_code(self, value):
        try:
            return Province.objects.get(code=value)
        except Province.DoesNotExist:
            raise serializers.ValidationError(f"Mã tỉnh {value} không có trong danh mục.") from None

    def validate_deadline(self, value):
        # Giữ nguyên hạn đã lưu thì không báo lỗi (sửa tin có hạn đã qua, ví dụ để sửa mô tả).
        unchanged = self.instance is not None and value == self.instance.deadline
        if value is not None and value < today() and not unchanged:
            raise serializers.ValidationError("Hạn nộp không được ở quá khứ.")
        return value

    def validate_skill_ids(self, value):
        if len(set(value)) != len(value):
            raise serializers.ValidationError("skill_ids có phần tử bị lặp lại.")
        found = set(Skill.objects.filter(id__in=value).values_list("id", flat=True))
        missing = sorted(set(value) - found)
        if missing:
            raise serializers.ValidationError(
                f"Kỹ năng không có trong danh mục: {', '.join(map(str, missing))}."
            )
        return value

    def validate_status(self, value):
        # Client cũ gửi Open để đăng tin. Chỉ admin mới được đưa tin lên Open.
        if value == JobStatus.OPEN and (
            self.instance is None or self.instance.status == JobStatus.DRAFT
        ):
            value = JobStatus.PENDING
        if value == JobStatus.REMOVED:
            raise serializers.ValidationError("Chỉ quản trị viên mới gỡ được tin.")
        if self.instance is None:
            if value == JobStatus.CLOSED:
                raise serializers.ValidationError("Khi tạo, status chỉ được là Draft hoặc Pending.")
        elif (
            value != self.instance.status
            and value not in ALLOWED_TRANSITIONS[JobStatus(self.instance.status)]
        ):
            raise serializers.ValidationError(
                f"Không đổi được trạng thái từ {self.instance.status} sang {value}."
            )
        return value

    # --- Nhiều trường ---

    def validate(self, attrs):
        instance = self.instance
        if instance is not None and instance.status == JobStatus.PENDING:
            # Chỉ được rút về nháp; sửa nội dung lúc này sẽ khác với bản admin đang xem.
            if attrs != {"status": JobStatus.DRAFT}:
                raise serializers.ValidationError(
                    "Tin đang chờ duyệt, hãy rút về nháp trước khi sửa."
                )
            return attrs
        if attrs.get("status") == JobStatus.CLOSED and len(attrs) > 1:
            raise serializers.ValidationError("Không thể vừa sửa nội dung vừa đóng tin.")
        if instance is not None and instance.status == JobStatus.REMOVED:
            raise serializers.ValidationError("Tin đã bị quản trị viên gỡ, không sửa được nữa.")
        if instance is not None and instance.status == JobStatus.CLOSED:
            raise serializers.ValidationError("Tin đã đóng, không sửa được nữa.")

        def effective(name):
            return attrs[name] if name in attrs else getattr(instance, name, None)

        salary_min, salary_max = effective("salary_min"), effective("salary_max")
        if salary_min is not None and salary_max is not None and salary_min > salary_max:
            raise serializers.ValidationError(
                {"salary_max": ["Lương tối đa phải lớn hơn hoặc bằng lương tối thiểu."]}
            )
        has_salary = salary_min is not None or salary_max is not None
        if has_salary and effective("currency") is None:
            raise serializers.ValidationError({"currency": ["Có mức lương thì phải chọn tiền tệ."]})

        # Mở một tin Draft đã quá hạn thì không có ý nghĩa: tin sẽ không hiện ở danh sách.
        deadline = effective("deadline")
        opening = attrs.get("status") == JobStatus.PENDING or (
            instance is not None
            and instance.status == JobStatus.OPEN
            and any(k != "status" for k in attrs)
        )
        if opening and deadline is not None and deadline < today():
            raise serializers.ValidationError(
                {"deadline": ["Hạn nộp đã qua, hãy đặt hạn mới trước khi mở tin."]}
            )
        return attrs
