"""Serializer cho API của user-service (docs/openapi/user-service.yaml)."""

import re
from urllib.parse import urlsplit, urlunsplit

from django.core.validators import RegexValidator, URLValidator
from rest_framework import serializers

from .models import (
    CandidateProfile,
    CompanyProfile,
    Province,
    Role,
    UserAddress,
    Ward,
    WorkExperience,
)

PHONE_TAKEN = "Số điện thoại đã được dùng cho tài khoản khác."
WEBSITE_TAKEN = "Website đã thuộc công ty khác."
MAX_SKILLS = 30
MAX_YEARS = 60
ADDRESS_LINE2_MAX = 45
# Key ảnh do POST /api/applications/uploads sinh: <prefix>/<sub>/<uuid4>.<jpg|png|webp>.
UUID_RE = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
IMAGE_EXT_RE = r"(jpg|png|webp)"


def validate_media_key(value, prefix, sub, field):
    """So khớp đúng dạng key đã cấp, không chỉ tiền tố (chặn `..`, thư mục con, đuôi khác)."""
    if value is None:
        return value
    if not re.fullmatch(rf"{prefix}/{sub}/{UUID_RE}\.{IMAGE_EXT_RE}", value):
        raise serializers.ValidationError(
            f"{field} phải là key do POST /api/applications/uploads cấp, "
            f"dạng {prefix}/{sub}/<uuid>.<jpg|png|webp>."
        )
    return value


class AccountFilterSerializer(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, max_length=200)
    role = serializers.ChoiceField(
        choices=[Role.CANDIDATE, Role.EMPLOYER, Role.ADMIN], required=False
    )
    is_active = serializers.ChoiceField(choices=["true", "false"], required=False)
    page = serializers.IntegerField(min_value=1, required=False)


class LockAccountSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)

    def validate_reason(self, value):
        if not isinstance(self.initial_data["reason"], str):
            raise serializers.ValidationError("Lý do phải là chuỗi.")
        return value


class MeSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    email = serializers.CharField()
    role = serializers.CharField(source="role.name")
    is_active = serializers.BooleanField()
    has_profile = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField()

    def get_has_profile(self, user):
        related = "candidate_profile" if user.role.name == "candidate" else "company_profile"
        return hasattr(user, related)


class CandidateProfileSerializer(serializers.ModelSerializer):
    """PUT ghi đè toàn bộ: trường tùy chọn không gửi thì thành null."""

    phone_number = serializers.CharField(
        max_length=20,
        allow_null=True,
        required=False,
        default=None,
        validators=[
            RegexValidator(r"^\+?[0-9]{9,15}$", "Số điện thoại gồm 9–15 chữ số, có thể có dấu +."),
        ],
    )
    avatar_key = serializers.CharField(
        max_length=255, allow_null=True, required=False, default=None
    )
    experience_years = serializers.IntegerField(
        min_value=0, max_value=MAX_YEARS, allow_null=True, required=False, default=None
    )
    bio = serializers.CharField(
        allow_null=True, allow_blank=True, required=False, default=None, trim_whitespace=False
    )

    class Meta:
        model = CandidateProfile
        fields = [
            "user_id",
            "full_name",
            "phone_number",
            "avatar_key",
            "experience_years",
            "bio",
            "updated_at",
        ]
        read_only_fields = ["user_id", "updated_at"]

    def validate_phone_number(self, value):
        # Kiểm tra tay thay cho UniqueValidator để null không bị coi là trùng nhau.
        # Hai request đồng thời vẫn có thể lọt qua đây: view bắt IntegrityError và trả cùng lỗi.
        if value is None:
            return value
        others = CandidateProfile.objects.filter(phone_number=value)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(PHONE_TAKEN)
        return value

    def validate_avatar_key(self, value):
        return validate_media_key(value, "avatars", self.context["sub"], "avatar_key")


def normalize_website(url):
    """Chuẩn hóa để so trùng: scheme và tên miền viết thường, bỏ `/` khi chỉ có tên miền.

    `https://ABC.vn/` và `https://abc.vn` là một website; đường dẫn và query giữ nguyên.
    """
    parts = urlsplit(url)
    path = "" if parts.path == "/" else parts.path
    return urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), path, parts.query, parts.fragment)
    )


class CompanyProfileSerializer(serializers.ModelSerializer):
    """PUT ghi đè toàn bộ: trường tùy chọn không gửi thì thành null."""

    description = serializers.CharField(
        allow_null=True, allow_blank=True, required=False, default=None, trim_whitespace=False
    )
    website = serializers.URLField(
        max_length=255,
        allow_null=True,
        allow_blank=True,
        required=False,
        default=None,
        validators=[URLValidator(schemes=["http", "https"])],
    )
    logo_key = serializers.CharField(max_length=255, allow_null=True, required=False, default=None)

    class Meta:
        model = CompanyProfile
        fields = ["user_id", "company_name", "description", "website", "logo_key", "updated_at"]
        read_only_fields = ["user_id", "updated_at"]

    def validate_website(self, value):
        # Cột UNIQUE + CHECK website <> '': trống thì lưu null. Kiểm tra trùng giống phone_number.
        if not value:
            return None
        value = normalize_website(value)
        others = CompanyProfile.objects.filter(website=value)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(WEBSITE_TAKEN)
        return value

    def validate_logo_key(self, value):
        return validate_media_key(value, "logos", self.context["sub"], "logo_key")


class CandidateSkillInputSerializer(serializers.Serializer):
    skill_id = serializers.IntegerField(min_value=1)
    years_of_experience = serializers.IntegerField(
        min_value=0, max_value=MAX_YEARS, allow_null=True, required=False, default=None
    )


class CandidateSkillListSerializer(serializers.ListSerializer):
    def validate(self, attrs):
        seen = set()
        for item in attrs:
            if item["skill_id"] in seen:
                raise serializers.ValidationError(f"skill_id {item['skill_id']} bị lặp lại.")
            seen.add(item["skill_id"])
        return attrs


def candidate_skills_input(data):
    return CandidateSkillListSerializer(
        child=CandidateSkillInputSerializer(), data=data, max_length=MAX_SKILLS
    )


def skills_output(skills, catalog):
    """`catalog` = {skill_id: {"name", "slug"}}; None khi Job Service không trả lời."""
    result = []
    for skill in skills:
        info = (catalog or {}).get(skill.skill_id, {})
        result.append(
            {
                "skill_id": skill.skill_id,
                "years_of_experience": skill.years_of_experience,
                "name": info.get("name"),
                "slug": info.get("slug"),
            }
        )
    return result


class WorkExperienceSerializer(serializers.ModelSerializer):
    end_date = serializers.DateField(allow_null=True, required=False, default=None)
    description = serializers.CharField(
        allow_null=True, allow_blank=True, required=False, default=None, trim_whitespace=False
    )

    class Meta:
        model = WorkExperience
        fields = ["id", "company_name", "job_title", "start_date", "end_date", "description"]
        read_only_fields = ["id"]

    def validate(self, attrs):
        # PATCH chỉ gửi một ngày: so với ngày còn lại đang lưu.
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if start and end and end < start:
            raise serializers.ValidationError(
                {"end_date": ["Ngày kết thúc phải sau hoặc bằng ngày bắt đầu."]}
            )
        return attrs


class ProvinceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Province
        fields = ["code", "name"]


class WardSerializer(serializers.ModelSerializer):
    province_code = serializers.CharField(source="province_id")

    class Meta:
        model = Ward
        fields = ["code", "name", "province_code"]


class AddressSerializer(serializers.ModelSerializer):
    ward_code = serializers.SlugRelatedField(
        source="ward",
        slug_field="code",
        queryset=Ward.objects.select_related("province"),
        write_only=True,
        error_messages={"does_not_exist": "Mã xã/phường {value} không tồn tại."},
    )
    ward = WardSerializer(read_only=True)
    province = serializers.SerializerMethodField()
    address_line_text2 = serializers.CharField(
        max_length=ADDRESS_LINE2_MAX, allow_null=True, allow_blank=True, required=False
    )

    class Meta:
        model = UserAddress
        fields = [
            "id",
            "ward_code",
            "ward",
            "province",
            "address_line_text1",
            "address_line_text2",
            "full_address_text",
        ]
        read_only_fields = ["id", "full_address_text"]

    def get_province(self, address):
        province = address.ward.province
        return {"code": province.code, "name": province.name}

    def validate_address_line_text2(self, value):
        # Chuỗi trống coi như không có dòng 2.
        return value or None

    def save(self, **kwargs):
        ward = self.validated_data.get("ward") or self.instance.ward
        line1 = self.validated_data.get(
            "address_line_text1", getattr(self.instance, "address_line_text1", None)
        )
        line2 = self.validated_data.get(
            "address_line_text2", getattr(self.instance, "address_line_text2", None)
        )
        parts = [line1, line2, ward.name, ward.province.name]
        kwargs["full_address_text"] = ", ".join(p for p in parts if p)
        return super().save(**kwargs)


def candidate_profile_detail(profile, skills, catalog):
    """Hồ sơ ứng viên cho người khác xem: không có số điện thoại, email."""
    return {
        "user_id": str(profile.pk),
        "full_name": profile.full_name,
        "avatar_key": profile.avatar_key,
        "experience_years": profile.experience_years,
        "bio": profile.bio,
        "skills": skills_output(skills, catalog),
        "experiences": WorkExperienceSerializer(profile.work_experiences.all(), many=True).data,
    }


def internal_user(user):
    """InternalUser: display_name lấy theo vai trò đang lưu, null nếu chưa có hồ sơ."""
    if user.role.name == Role.CANDIDATE:
        profile = getattr(user, "candidate_profile", None)
        display_name = profile.full_name if profile else None
    else:
        profile = getattr(user, "company_profile", None)
        display_name = profile.company_name if profile else None
    return {
        "id": str(user.pk),
        "email": user.email,
        "role": user.role.name,
        "is_active": user.is_active,
        "display_name": display_name,
    }
