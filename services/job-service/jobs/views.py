import unicodedata
from urllib.parse import urlsplit

from django.db import IntegrityError, transaction
from django.db.models import Count, F, Q
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import exceptions, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import search, user_client
from .auth import HasInternalToken, IsAdmin, IsEmployer
from .models import Currency, Job, JobSkill, JobStatus, Province, Skill, WorkModel
from .serializers import (
    MAX_ID,
    AdminJobFilterSerializer,
    AdminJobSerializer,
    CurrencySerializer,
    InternalJobFilterSerializer,
    InternalOpenJobSerializer,
    JobFilterSerializer,
    JobRejectSerializer,
    JobRemoveSerializer,
    JobReviewSerializer,
    JobSerializer,
    JobSummarySerializer,
    JobWriteSerializer,
    MyJobFilterSerializer,
    ProvinceSerializer,
    SkillSerializer,
    WorkModelSerializer,
    today,
)

NO_COMPANY_PROFILE = "Bạn cần tạo hồ sơ công ty trước khi đăng hoặc sửa tin."
USER_SERVICE_DOWN = "Không lấy được thông tin công ty, vui lòng thử lại sau."
JOB_CHANGED = "Tin vừa được thay đổi ở nơi khác, hãy tải lại và thử lại."


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    """Health check cho ALB target group và kiểm tra nhanh khi deploy."""
    return Response({"service": "job-service", "status": "ok"})


class JobPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50

    def _relative(self, url):
        # Đường dẫn tương đối: sau CloudFront → API Gateway → ALB, host service nhìn thấy là của
        # ALB nội bộ (http) nên link tuyệt đối sẽ sai. Frontend gọi cùng domain nên dùng thẳng được.
        if url is None:
            return None
        parts = urlsplit(url)
        return f"{parts.path}?{parts.query}" if parts.query else parts.path

    def get_next_link(self):
        return self._relative(super().get_next_link())

    def get_previous_link(self):
        return self._relative(super().get_previous_link())


def job_queryset():
    return Job.objects.select_related("province", "currency", "work_model").prefetch_related(
        "skills"
    )


def open_jobs(queryset):
    """Tin nhận hồ sơ được: `Open` và chưa quá hạn (tin quá hạn vẫn `Open` trong database)."""
    return queryset.filter(
        Q(deadline__isnull=True) | Q(deadline__gte=today()), status=JobStatus.OPEN
    )


def paginated(request, queryset, serializer_class):
    paginator = JobPagination()
    page = paginator.paginate_queryset(queryset, request)
    return paginator.get_paginated_response(serializer_class(page, many=True).data)


def validated_query(serializer_class, request):
    serializer = serializer_class(data=request.query_params)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class ServiceUnavailable(exceptions.APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = USER_SERVICE_DOWN
    default_code = "service_unavailable"


def company_info(employer_id):
    """Tên và logo công ty từ User Service: chưa có hồ sơ → 400, không trả lời → 503."""
    try:
        company = user_client.fetch_company(employer_id)
    except user_client.UserServiceUnavailable:
        raise ServiceUnavailable from None
    if company is None:
        raise exceptions.ValidationError({"detail": NO_COMPANY_PROFILE})
    return company


def set_skills(job, skill_ids):
    JobSkill.objects.filter(job=job).delete()
    JobSkill.objects.bulk_create([JobSkill(job=job, skill_id=skill_id) for skill_id in skill_ids])


def apply_fields(job, data):
    """Gán các trường đã kiểm tra lên tin (chưa lưu)."""
    for name in ("title", "description", "requirements", "salary_min", "salary_max"):
        if name in data:
            setattr(job, name, data[name])
    for name in ("currency", "work_model", "employment_type", "deadline", "status"):
        if name in data:
            setattr(job, name, data[name])
    if "province_code" in data:
        job.province = data["province_code"]


# ---------- Tin tuyển dụng ----------


class JobListCreateView(APIView):
    """GET công khai (không đọc danh tính); POST chỉ cho nhà tuyển dụng."""

    def get_authenticators(self):
        return [] if self.request.method == "GET" else super().get_authenticators()

    def get_permissions(self):
        if self.request.method == "GET":
            return [AllowAny()]
        return [IsAuthenticated(), IsEmployer()]

    def get(self, request):
        params = validated_query(JobFilterSerializer, request)
        # Tin quá hạn vẫn là Open trong database nhưng không hiện ở danh sách công khai.
        jobs = open_jobs(job_queryset())
        if params.get("province_code"):
            jobs = jobs.filter(province_id=params["province_code"])
        if params.get("skills"):
            matching = JobSkill.objects.filter(skill__slug__in=params["skills"]).values("job_id")
            jobs = jobs.filter(id__in=matching)
        if params.get("work_model"):
            jobs = jobs.filter(work_model__name=params["work_model"])
        if params.get("employment_type"):
            jobs = jobs.filter(employment_type=params["employment_type"])
        if params.get("employer_id"):
            jobs = jobs.filter(employer_id=params["employer_id"])
        if params.get("salary_min") is not None:
            # Cùng tiền tệ và có thể trả mức mong muốn (lương tối đa đủ lớn, hoặc chỉ ghi lương
            # tối thiểu), cộng với tin không ghi lương. Tin ghi lương bằng tiền tệ khác không
            # so sánh được nên bị loại.
            wanted = params["salary_min"]
            currency = params.get("currency") or "VND"
            no_salary = Q(salary_min__isnull=True, salary_max__isnull=True)
            reaches = Q(salary_max__gte=wanted) | Q(
                salary_max__isnull=True, salary_min__isnull=False
            )
            jobs = jobs.filter(no_salary | (Q(currency__code=currency) & reaches))
        text = params.get("q", "").strip()
        if text:
            jobs = search.apply_search(jobs, text)
        ordering = params.get("ordering") or ("relevance" if text else "newest")
        if ordering == "relevance" and not search.has_rank(jobs):
            ordering = "newest"  # Không có từ khóa (hoặc không xếp hạng được) thì mới nhất trước.
        order_by = {
            "newest": ("-created_at", "-id"),
            "relevance": ("-rank", "-created_at", "-id"),
            # Lương tối đa (không có thì lấy tối thiểu) rồi tối thiểu, giảm dần; không ghi lương
            # xuống cuối. So theo số, không quy đổi tiền tệ.
            "salary_desc": (
                Coalesce("salary_max", "salary_min").desc(nulls_last=True),
                F("salary_min").desc(nulls_last=True),
                "-created_at",
                "-id",
            ),
        }[ordering]
        return paginated(request, jobs.order_by(*order_by), JobSummarySerializer)

    def post(self, request):
        serializer = JobWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        employer_id = request.user.sub
        company = company_info(employer_id)  # Sau khi kiểm tra dữ liệu để khỏi gọi mạng vô ích.
        with transaction.atomic():
            job = Job(employer_id=employer_id, company_name=company.company_name)
            job.company_logo_key = company.logo_key
            job.status = JobStatus.DRAFT
            apply_fields(job, data)
            job.save()
            set_skills(job, data.get("skill_ids", []))
            # updated_at lúc mới tạo bằng created_at (auto_now_add và auto_now chạy hai lần riêng).
            Job.objects.filter(pk=job.pk).update(updated_at=job.created_at)
        return Response(JobSerializer(job_queryset().get(pk=job.pk)).data, status.HTTP_201_CREATED)


class MyJobListView(APIView):
    permission_classes = [IsAuthenticated, IsEmployer]

    def get(self, request):
        params = validated_query(MyJobFilterSerializer, request)
        jobs = job_queryset().filter(employer_id=request.user.sub)
        if params.get("status"):
            jobs = jobs.filter(status=params["status"])
        return paginated(request, jobs.order_by("-created_at", "-id"), JobSummarySerializer)


class MyJobDetailView(APIView):
    permission_classes = [IsAuthenticated, IsEmployer]

    def get(self, request, id):
        # Tin của người khác trả 404, không lộ id nào tồn tại.
        job = get_object_or_404(job_queryset(), pk=id, employer_id=request.user.sub)
        return Response(JobSerializer(job).data)


class JobDetailView(APIView):
    """GET công khai (không đọc danh tính); PATCH chỉ chủ tin."""

    def get_authenticators(self):
        return [] if self.request.method == "GET" else super().get_authenticators()

    def get_permissions(self):
        if self.request.method == "GET":
            return [AllowAny()]
        return [IsAuthenticated(), IsEmployer()]

    def get(self, request, id):
        # Draft không bao giờ lộ ở route công khai (không có claims để biết ai là chủ tin).
        hidden = [JobStatus.DRAFT, JobStatus.PENDING, JobStatus.REMOVED]
        job = get_object_or_404(job_queryset().exclude(status__in=hidden), pk=id)
        return Response(JobSerializer(job).data)

    def patch(self, request, id):
        job = get_object_or_404(job_queryset(), pk=id)
        if job.employer_id != request.user.sub:
            # Draft của người khác coi như không tồn tại; tin đã công khai thì báo không đủ quyền.
            if job.status in (JobStatus.DRAFT, JobStatus.PENDING):
                raise exceptions.NotFound()
            raise exceptions.PermissionDenied("Chỉ chủ tin mới được sửa tin này.")

        serializer = JobWriteSerializer(job, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        # Chỉ đổi trạng thái thì không gọi User Service, để vẫn đóng được tin khi nó gặp sự cố.
        content_changed = any(name != "status" for name in data)
        company = company_info(job.employer_id) if content_changed else None

        try:
            with transaction.atomic():
                locked = Job.objects.select_for_update().get(pk=job.pk)
                if locked.status != job.status:
                    raise exceptions.ValidationError({"detail": JOB_CHANGED})
                if company is not None:
                    locked.company_name = company.company_name
                    locked.company_logo_key = company.logo_key
                apply_fields(locked, data)
                if content_changed and job.status == JobStatus.OPEN:
                    locked.status = JobStatus.PENDING
                if locked.status == JobStatus.PENDING:
                    locked.rejection_reason = None
                locked.save()
                if "skill_ids" in data:
                    set_skills(locked, data["skill_ids"])
        except IntegrityError:
            # Hai PATCH đồng thời của cùng chủ tin gộp thành lương không hợp lệ (CHECK ở database).
            raise exceptions.ValidationError({"detail": JOB_CHANGED}) from None
        return Response(JobSerializer(job_queryset().get(pk=job.pk)).data)


class AdminJobListView(APIView):
    """Mọi tin của mọi công ty, đủ năm trạng thái, cho trang kiểm duyệt tin."""

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        params = validated_query(AdminJobFilterSerializer, request)
        jobs = job_queryset()
        if params.get("status"):
            jobs = jobs.filter(status=params["status"])
        # Chữ có dấu tổ hợp (NFD, thường gặp khi gõ trên macOS) phải khớp dữ liệu NFC.
        text = unicodedata.normalize("NFC", params.get("q", ""))
        if text:
            jobs = jobs.filter(Q(title__icontains=text) | Q(company_name__icontains=text))
        return paginated(request, jobs.order_by("-created_at", "-id"), AdminJobSerializer)


class JobReviewView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]
    approve = False

    @transaction.atomic
    def post(self, request, id):
        job = get_object_or_404(Job.objects.select_for_update(), pk=id)
        if job.status != JobStatus.PENDING:
            raise exceptions.ValidationError({"detail": "Tin không còn chờ duyệt."})
        serializer_class = JobReviewSerializer if self.approve else JobRejectSerializer
        serializer = serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        # Chủ tin có thể rút về, sửa rồi gửi lại trong lúc admin đang đọc bản cũ.
        if serializer.validated_data["updated_at"] != job.updated_at:
            raise exceptions.ValidationError(
                {"detail": "Tin vừa được nhà tuyển dụng sửa. Hãy đọc lại nội dung mới."}
            )
        if self.approve:
            if job.deadline and job.deadline < today():
                raise exceptions.ValidationError(
                    {"detail": "Tin đã hết hạn. Hãy từ chối để nhà tuyển dụng sửa hạn nộp."}
                )
            job.status = JobStatus.OPEN
            job.rejection_reason = None
        else:
            job.status = JobStatus.DRAFT
            job.rejection_reason = serializer.validated_data["reason"]
        job.save()
        return Response(JobSerializer(job_queryset().get(pk=job.pk)).data)


class JobRemoveView(APIView):
    """Admin gỡ tin vi phạm kèm lý do. Tin Removed biến khỏi tìm kiếm, gợi ý và chi tiết công khai;
    hồ sơ đã nộp giữ nguyên (application-service không bị đụng tới)."""

    permission_classes = [IsAuthenticated, IsAdmin]

    def post(self, request, id):
        serializer = JobRemoveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # Draft và Pending chưa công khai nên không có gì để gỡ: coi như không tồn tại.
            job = get_object_or_404(
                Job.objects.select_for_update().exclude(
                    status__in=[JobStatus.DRAFT, JobStatus.PENDING]
                ),
                pk=id,
            )
            if job.status == JobStatus.REMOVED:
                raise exceptions.ValidationError({"detail": "Tin đã bị gỡ trước đó."})
            job.status = JobStatus.REMOVED
            job.removed_reason = serializer.validated_data["reason"]
            job.removed_at = timezone.now()
            job.save()
        return Response(JobSerializer(job_queryset().get(pk=job.pk)).data)


# ---------- Danh mục (công khai) ----------


class CatalogView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    model = None
    serializer_class = None

    def get_queryset(self, request):
        return self.model.objects.all()

    def get(self, request):
        return Response(self.serializer_class(self.get_queryset(request), many=True).data)


class SkillListView(CatalogView):
    model = Skill
    serializer_class = SkillSerializer

    def get_queryset(self, request):
        skills = super().get_queryset(request)
        raw = request.query_params.get("ids")
        if raw:
            try:
                ids = [int(part) for part in raw.split(",") if part.strip()]
            except ValueError:
                raise exceptions.ValidationError(
                    {"ids": ["ids phải là danh sách số nguyên phân tách bằng dấu phẩy."]}
                ) from None
            # Id không tồn tại thì bỏ qua; id ngoài khoảng của cột int4 chắc chắn không tồn tại
            # (đưa vào truy vấn sẽ gây lỗi 500).
            skills = skills.filter(id__in=[i for i in ids if 1 <= i <= MAX_ID])
        return skills


class ProvinceListView(CatalogView):
    model = Province
    serializer_class = ProvinceSerializer


class CurrencyListView(CatalogView):
    model = Currency
    serializer_class = CurrencySerializer


class WorkModelListView(CatalogView):
    model = WorkModel
    serializer_class = WorkModelSerializer


# ---------- API nội bộ: chỉ gọi qua ECS Service Connect; từ Internet thì ALB trả 404 ----------


class InternalOpenJobsView(APIView):
    authentication_classes = []
    permission_classes = [HasInternalToken]

    def get(self, request):
        params = validated_query(InternalJobFilterSerializer, request)
        jobs = open_jobs(job_queryset())
        jobs = jobs.order_by("-created_at", "-id")[: params["limit"]]
        return Response(InternalOpenJobSerializer(jobs, many=True).data)


class JobStatsView(APIView):
    """Số tin theo trạng thái cho trang thống kê của quản trị viên."""

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        counts = dict(Job.objects.values_list("status").annotate(n=Count("id")))
        by_status = {value: counts.get(value, 0) for value in JobStatus.values}
        return Response({"total": sum(by_status.values()), "by_status": by_status})
