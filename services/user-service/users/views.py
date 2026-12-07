from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import exceptions, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import job_client
from .auth import HasRole, IsCandidate
from .models import CandidateProfile, CandidateSkill, Role, User, UserAddress, WorkExperience
from .serializers import (
    PHONE_TAKEN,
    AddressSerializer,
    CandidateProfileSerializer,
    MeSerializer,
    WorkExperienceSerializer,
    candidate_skills_input,
    skills_output,
)

EMAIL_MAX_LENGTH = User._meta.get_field("email").max_length
USER_NOT_REGISTERED = "Chưa có tài khoản trong hệ thống, gọi GET /api/users/me trước."
PROFILE_REQUIRED = "Cần tạo hồ sơ ứng viên trước."
JOB_SERVICE_DOWN = "Không lấy được danh mục kỹ năng, vui lòng thử lại sau."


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


class CandidateProfileView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get(self, request):
        profile = current_candidate_profile(request)
        if profile is None:
            raise exceptions.NotFound("Chưa có hồ sơ ứng viên.")
        return Response(CandidateProfileSerializer(profile).data)

    def put(self, request):
        user = current_user(request)
        try:
            return self._save(request, user)
        except IntegrityError:
            # Hai request đồng thời lọt qua bước kiểm tra của serializer:
            # - cùng một số điện thoại của hai người: UNIQUE phone_number chặn một bên;
            # - hai PUT đầu tiên của cùng người: cả hai INSERT cùng khóa chính user_id.
            phone = request.data.get("phone_number") if isinstance(request.data, dict) else None
            taken = (
                phone
                and CandidateProfile.objects.filter(phone_number=phone).exclude(pk=user.pk).exists()
            )
            if taken:
                raise exceptions.ValidationError({"phone_number": [PHONE_TAKEN]}) from None
            # Trường hợp còn lại: hồ sơ vừa được tạo, ghi đè lại một lần nữa.
            return self._save(request, user)

    def _save(self, request, user):
        profile = CandidateProfile.objects.filter(pk=user.pk).first()
        serializer = CandidateProfileSerializer(
            profile, data=request.data, context={"sub": request.user.sub}
        )
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save(user=user)
        return Response(serializer.data)


class SkillsView(APIView):
    permission_classes = [IsAuthenticated, IsCandidate]

    def get(self, request):
        profile = current_candidate_profile(request)
        skills = list(profile.skills.order_by("skill_id")) if profile else []
        try:
            catalog = job_client.fetch_skills(s.skill_id for s in skills)
        except job_client.JobServiceUnavailable:
            catalog = None  # Vẫn trả danh sách, chỉ thiếu tên.
        return Response(skills_output(skills, catalog))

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
    permission_classes = [IsAuthenticated, HasRole]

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
    permission_classes = [IsAuthenticated, HasRole]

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
