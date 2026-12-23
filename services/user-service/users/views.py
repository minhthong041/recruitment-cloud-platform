from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import exceptions, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import application_client, cognito_client, job_client
from .auth import (
    HasInternalToken,
    HasRole,
    IsAdmin,
    IsCandidate,
    IsCandidateOrEmployer,
    IsEmployer,
    current_role,
)
from .models import (
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Province,
    Role,
    User,
    UserAddress,
    WorkExperience,
)
from .serializers import (
    PHONE_TAKEN,
    WEBSITE_TAKEN,
    AccountFilterSerializer,
    AddressSerializer,
    CandidateProfileSerializer,
    CompanyProfileSerializer,
    LockAccountSerializer,
    MeSerializer,
    ProvinceSerializer,
    WardSerializer,
    WorkExperienceSerializer,
    candidate_profile_detail,
    candidate_skills_input,
    internal_user,
    skills_output,
)

EMAIL_MAX_LENGTH = User._meta.get_field("email").max_length
USER_NOT_REGISTERED = "Chưa có tài khoản trong hệ thống, gọi GET /api/users/me trước."
PROFILE_REQUIRED = "Cần tạo hồ sơ ứng viên trước."
JOB_SERVICE_DOWN = "Không lấy được danh mục kỹ năng, vui lòng thử lại sau."
APPLICATION_SERVICE_DOWN = "Không kiểm tra được quyền xem hồ sơ, vui lòng thử lại sau."
EMPLOYER_PROFILE_FORBIDDEN = "Chỉ xem được hồ sơ của ứng viên đã nộp vào tin của bạn."


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    """Health check cho ALB target group và kiểm tra nhanh khi deploy."""
    return Response({"service": "user-service", "status": "ok"})


def current_user(request):
    """Bản ghi users của người gọi; chỉ GET /api/users/me tạo bản ghi."""
    user = User.objects.select_related("role").filter(pk=request.user.sub).first()
    if user is None:
        raise exceptions.NotFound(USER_NOT_REGISTERED)
    return user


def current_candidate_profile(request):
    """Hồ sơ ứng viên của người gọi hoặc None (sau khi đã chắc có bản ghi users)."""
    user = current_user(request)
    return CandidateProfile.objects.filter(pk=user.pk).first()


class MeView(APIView):
    permission_classes = [IsAuthenticated, HasRole]

    def get(self, request):
        identity = request.user
        if not identity.email:
            raise exceptions.AuthenticationFailed("Thiếu header x-user-email.")
        if len(identity.email) > EMAIL_MAX_LENGTH:
            # Cột users.email là varchar(100); để tới database thì PostgreSQL báo lỗi 500.
            raise exceptions.ValidationError(
                {"detail": f"Email dài quá {EMAIL_MAX_LENGTH} ký tự, không lưu được."}
            )
        role = Role.objects.get(name=identity.role)
        user, created = User.objects.select_related("role").get_or_create(
            pk=identity.sub, defaults={"email": identity.email, "role": role}
        )
        if not created and (user.email != identity.email or user.role_id != role.pk):
            # Token là nguồn gốc: email đổi trên Cognito, hoặc admin đổi nhóm.
            user.email = identity.email
            user.role = role
            user.save(update_fields=["email", "role", "updated_at"])
        return Response(MeSerializer(user).data)


def upsert_profile(request, user, model, serializer_class, unique_field, taken_message):
    """PUT hồ sơ ứng viên/công ty: chưa có thì tạo, có rồi thì ghi đè toàn bộ."""

    def save():
        instance = model.objects.filter(pk=user.pk).first()
        context = {"sub": request.user.sub}
        serializer = serializer_class(instance, data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save(user=user)
        return Response(serializer.data)

    try:
        return save()
    except IntegrityError:
        # Hai request đồng thời lọt qua bước kiểm tra của serializer:
        # - cùng một giá trị UNIQUE (số điện thoại, website) của hai người: database chặn một bên;
        # - hai PUT đầu tiên của cùng người: cả hai INSERT cùng khóa chính user_id.
        value = request.data.get(unique_field) if isinstance(request.data, dict) else None
        taken = value and model.objects.filter(**{unique_field: value}).exclude(pk=user.pk).exists()
        if taken:
            raise exceptions.ValidationError({unique_field: [taken_message]}) from None
        # Trường hợp còn lại: hồ sơ vừa được tạo, ghi đè lại một lần nữa.
        return save()


class CandidateProfileView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get(self, request):
        profile = current_candidate_profile(request)
        if profile is None:
            raise exceptions.NotFound("Chưa có hồ sơ ứng viên.")
        return Response(CandidateProfileSerializer(profile).data)

    def put(self, request):
        user = current_user(request)
        return upsert_profile(
            request, user, CandidateProfile, CandidateProfileSerializer, "phone_number", PHONE_TAKEN
        )


class CompanyProfileView(APIView):
    permission_classes = [IsAuthenticated, IsEmployer]

    def get(self, request):
        user = current_user(request)
        profile = CompanyProfile.objects.filter(pk=user.pk).first()
        if profile is None:
            raise exceptions.NotFound("Chưa có hồ sơ công ty.")
        return Response(CompanyProfileSerializer(profile).data)

    def put(self, request):
        user = current_user(request)
        return upsert_profile(
            request, user, CompanyProfile, CompanyProfileSerializer, "website", WEBSITE_TAKEN
        )


class SkillsView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get(self, request):
        profile = current_candidate_profile(request)
        skills = list(profile.skills.order_by("skill_id")) if profile else []
        return Response(skills_output(skills, fetch_skill_catalog(skills)))

    def put(self, request):
        profile = current_candidate_profile(request)
        if profile is None:
            raise exceptions.ValidationError({"non_field_errors": [PROFILE_REQUIRED]})
        serializer = candidate_skills_input(request.data)
        serializer.is_valid(raise_exception=True)
        items = serializer.validated_data

        try:
            catalog = job_client.fetch_skills(item["skill_id"] for item in items)
        except job_client.JobServiceUnavailable:
            return Response(
                {"detail": JOB_SERVICE_DOWN}, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        errors = [
            {}
            if item["skill_id"] in catalog
            else {"skill_id": [f"Kỹ năng {item['skill_id']} không có trong danh mục."]}
            for item in items
        ]
        if any(errors):
            raise exceptions.ValidationError(errors)

        with transaction.atomic():
            # Khóa hồ sơ để hai PUT đồng thời (bấm lưu hai lần) chạy lần lượt; nếu không, request
            # sau không thấy dòng request trước vừa thêm và INSERT bị trùng khóa chính kép.
            CandidateProfile.objects.select_for_update().get(pk=profile.pk)
            profile.skills.all().delete()
            CandidateSkill.objects.bulk_create(
                CandidateSkill(
                    candidate=profile,
                    skill_id=item["skill_id"],
                    years_of_experience=item["years_of_experience"],
                )
                for item in items
            )
        skills = list(profile.skills.order_by("skill_id"))
        return Response(skills_output(skills, catalog))


class ExperienceListView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get(self, request):
        profile = current_candidate_profile(request)
        experiences = profile.work_experiences.all() if profile else []
        return Response(WorkExperienceSerializer(experiences, many=True).data)

    def post(self, request):
        profile = current_candidate_profile(request)
        if profile is None:
            raise exceptions.ValidationError({"non_field_errors": [PROFILE_REQUIRED]})
        serializer = WorkExperienceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(candidate=profile)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class ExperienceDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get_object(self, request, pk):
        user = current_user(request)
        # Bản ghi của người khác cũng trả 404 để không lộ id nào tồn tại.
        return get_object_or_404(WorkExperience, pk=pk, candidate_id=user.pk)

    def patch(self, request, pk):
        experience = self.get_object(request, pk)
        serializer = WorkExperienceSerializer(experience, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self.get_object(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AddressListView(APIView):
    permission_classes = [IsAuthenticated, IsCandidateOrEmployer]

    def get(self, request):
        user = current_user(request)
        addresses = UserAddress.objects.filter(user=user).select_related("ward__province")
        return Response(AddressSerializer(addresses, many=True).data)

    def post(self, request):
        user = current_user(request)
        serializer = AddressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(user=user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AddressDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCandidateOrEmployer]

    def get_object(self, request, pk):
        user = current_user(request)
        return get_object_or_404(
            UserAddress.objects.select_related("ward__province"), pk=pk, user=user
        )

    def patch(self, request, pk):
        address = self.get_object(request, pk)
        serializer = AddressSerializer(address, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self.get_object(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def fetch_skill_catalog(skills):
    """Tên kỹ năng từ Job Service; None khi Job Service không trả lời (vẫn trả, chỉ thiếu tên)."""
    try:
        return job_client.fetch_skills(s.skill_id for s in skills)
    except job_client.JobServiceUnavailable:
        return None


# --- Xem hồ sơ của người khác ---


class PublicCompanyProfileView(APIView):
    """Công khai: API Gateway xóa header x-user-* ở route này nên không đọc danh tính."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, user_id):
        profile = get_object_or_404(CompanyProfile, pk=user_id)
        return Response(CompanyProfileSerializer(profile).data)


class CandidateProfileDetailView(APIView):
    """Ứng viên chỉ xem chính mình; employer chỉ xem ứng viên đã nộp vào tin của mình.

    Admin không xem được.
    """

    permission_classes = [IsAuthenticated, IsCandidateOrEmployer]

    def get(self, request, user_id):
        # Kiểm tra quyền trước khi tìm hồ sơ để không lộ id nào có hồ sơ.
        if current_role(request) == Role.CANDIDATE and request.user.sub != user_id:
            raise exceptions.PermissionDenied("Ứng viên chỉ xem được hồ sơ của chính mình.")
        if current_role(request) == Role.EMPLOYER:
            try:
                allowed = application_client.has_applied(request.user.sub, user_id)
            except application_client.ApplicationServiceUnavailable:
                return Response(
                    {"detail": APPLICATION_SERVICE_DOWN},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            if not allowed:
                raise exceptions.PermissionDenied(EMPLOYER_PROFILE_FORBIDDEN)
        profile = get_object_or_404(CandidateProfile, pk=user_id)
        skills = list(profile.skills.order_by("skill_id"))
        return Response(candidate_profile_detail(profile, skills, fetch_skill_catalog(skills)))


# --- API nội bộ: chỉ gọi qua ECS Service Connect; từ Internet thì ALB trả 404 ---


class InternalUserView(APIView):
    authentication_classes = []
    permission_classes = [HasInternalToken]

    def get(self, request, user_id):
        user = get_object_or_404(
            User.objects.select_related("role", "candidate_profile", "company_profile"), pk=user_id
        )
        return Response(internal_user(user))


class InternalUserSkillsView(APIView):
    authentication_classes = []
    permission_classes = [HasInternalToken]

    def get(self, request, user_id):
        # Theo vai trò đang lưu (không có token người dùng ở lời gọi nội bộ).
        user = get_object_or_404(User, pk=user_id, role__name=Role.CANDIDATE)
        skills = list(CandidateSkill.objects.filter(candidate_id=user.pk).order_by("skill_id"))
        return Response(skills_output(skills, fetch_skill_catalog(skills)))


# --- Danh mục tỉnh/xã (công khai) ---


class ProvinceListView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(ProvinceSerializer(Province.objects.all(), many=True).data)


class WardListView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, code):
        province = get_object_or_404(Province, pk=code)
        return Response(WardSerializer(province.wards.all(), many=True).data)


class AccountPagination(PageNumberPagination):
    page_size = 20

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        for key in ("next", "previous"):
            if response.data[key]:
                response.data[key] = response.data[key].removeprefix(
                    self.request.build_absolute_uri("/").rstrip("/")
                )
        return response


class AccountListView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        filters = AccountFilterSerializer(data=request.query_params.dict())
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        paginator = AccountPagination()
        users = User.objects.select_related("role").order_by("-created_at", "id")
        if params.get("q"):
            users = users.filter(email__icontains=params["q"])
        if "role" in params:
            users = users.filter(role__name=params["role"])
        if "is_active" in params:
            users = users.filter(is_active=params["is_active"] == "true")
        page = paginator.paginate_queryset(users, request)
        return paginator.get_paginated_response(
            [
                {
                    "id": user.id,
                    "email": user.email,
                    "role": user.role.name,
                    "is_active": user.is_active,
                    "lock_reason": user.lock_reason,
                }
                for user in page
            ]
        )


class AccountStatusView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]
    active = None

    @transaction.atomic
    def patch(self, request, user_id):
        reason = None
        if not self.active:
            if user_id == request.user.sub:
                raise exceptions.PermissionDenied("Không thể tự khóa tài khoản.")
            data = LockAccountSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            reason = data.validated_data["reason"]

        # Tuần tự hóa thao tác trên cùng tài khoản. Gửi lại cả khi DB đã có
        # trạng thái đích để đồng bộ lại sau lần gọi Cognito bị mất phản hồi.
        user = get_object_or_404(User.objects.select_for_update(), pk=user_id)
        if not self.active and user.role.name == Role.ADMIN:
            raise exceptions.PermissionDenied("Không thể khóa tài khoản quản trị viên.")
        user.is_active = self.active
        user.lock_reason = reason
        user.save(update_fields=["is_active", "lock_reason", "updated_at"])
        cognito_client.set_active(user.id, self.active)
        return Response({"id": user.id, "is_active": user.is_active, "lock_reason": reason})


class UserStatsView(APIView):
    """Số tài khoản theo vai trò và trạng thái cho trang thống kê của quản trị viên."""

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        by_role = dict(User.objects.values_list("role__name").annotate(n=Count("id")))
        active = User.objects.filter(is_active=True).count()
        total = User.objects.count()
        since = timezone.now() - timedelta(days=7)
        return Response(
            {
                "total": total,
                "by_role": {
                    Role.CANDIDATE: by_role.get(Role.CANDIDATE, 0),
                    Role.EMPLOYER: by_role.get(Role.EMPLOYER, 0),
                    Role.ADMIN: by_role.get(Role.ADMIN, 0),
                },
                "active": active,
                "locked": total - active,
                "new_last_7_days": User.objects.filter(created_at__gte=since).count(),
            }
        )
