"""Nộp hồ sơ, xem hồ sơ, đổi trạng thái (Approve/Reject) và link tải CV.

Theo docs/openapi/application-service.yaml. Sau khi commit gửi sự kiện SQS (ApplicationSubmitted,
ApplicationStatusChanged) cho Notification Service (app/events.py); gửi lỗi chỉ ghi log.
"""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Annotated, Literal

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import events
from app.auth import ADMIN, CANDIDATE, EMPLOYER, CurrentUser, CurrentUserDep, require_group
from app.clients import DependencyUnavailable, ServiceClients, get_service_clients
from app.config import settings
from app.db import get_session
from app.events import EventPublisher, get_event_publisher
from app.models import Application, ApplicationStatus, ApplicationStatusHistory
from app.storage import get_s3_client, run_s3

logger = logging.getLogger(__name__)
router = APIRouter()

SessionDep = Annotated[AsyncSession, Depends(get_session)]
ClientsDep = Annotated[ServiceClients, Depends(get_service_clients)]
S3Dep = Annotated[object, Depends(get_s3_client)]
PublisherDep = Annotated[EventPublisher, Depends(get_event_publisher)]
CandidateDep = Annotated[CurrentUser, Depends(require_group(CANDIDATE))]
EmployerDep = Annotated[CurrentUser, Depends(require_group(EMPLOYER))]
AdminDep = Annotated[CurrentUser, Depends(require_group(ADMIN))]

CV_URL_EXPIRES_IN = 300  # giây
# Hạn nộp (deadline) là ngày theo giờ Việt Nam, hết ngày đó mới coi là quá hạn.
VIETNAM_TZ = timezone(timedelta(hours=7))

S = ApplicationStatus
ALLOWED_TRANSITIONS: dict[ApplicationStatus, set[ApplicationStatus]] = {
    S.PENDING: {S.REVIEWED, S.INTERVIEWING, S.APPROVED, S.REJECTED},
    S.REVIEWED: {S.INTERVIEWING, S.APPROVED, S.REJECTED},
    S.INTERVIEWING: {S.APPROVED, S.REJECTED},
    S.APPROVED: set(),
    S.REJECTED: set(),
}


# ---------- Schemas ----------


class ApplicationCreate(BaseModel):
    job_id: uuid.UUID
    cv_key: str = Field(min_length=1, max_length=255)
    cover_letter: str | None = Field(default=None, max_length=5000)


class StatusUpdate(BaseModel):
    # Không cho quay về Pending (sai → 400 như mọi lỗi kiểu dữ liệu).
    status: Literal["Reviewed", "Interviewing", "Approved", "Rejected"]
    note: str | None = Field(default=None, max_length=1000)


class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    job_id: uuid.UUID
    job_title: str
    employer_id: uuid.UUID
    candidate_id: uuid.UUID
    candidate_name: str
    candidate_email: str
    cv_key: str
    cover_letter: str | None
    status: ApplicationStatus
    applied_at: datetime
    updated_at: datetime | None


class StatusHistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    old_status: ApplicationStatus | None
    new_status: ApplicationStatus
    changed_by: uuid.UUID
    note: str | None
    changed_at: datetime


class ApplicationDetailOut(ApplicationOut):
    history: list[StatusHistoryOut]


class ApplicationPage(BaseModel):
    count: int
    next: str | None
    previous: str | None
    results: list[ApplicationOut]


class DownloadUrl(BaseModel):
    url: str
    expires_in: int


# ---------- Helpers ----------


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail)


def _not_found() -> HTTPException:
    # Người không liên quan cũng nhận 404 để không lộ hồ sơ có tồn tại hay không.
    return HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy hồ sơ.")


def _now() -> datetime:
    return datetime.now(UTC)


def _today_vietnam() -> date:
    return datetime.now(VIETNAM_TZ).date()


async def _cv_exists(s3, key: str) -> bool:
    try:
        await run_s3(s3.head_object, Bucket=settings.cv_bucket_name, Key=key)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code in {"404", "NoSuchKey", "NotFound"}:
            return False
        # 403: task role thiếu quyền. Lưu ý thiếu s3:ListBucket thì S3 trả 403 (không phải 404)
        # cho cả file không tồn tại, nên task role cần s3:GetObject + s3:ListBucket trên bucket CV.
        logger.error("HeadObject %s lỗi %s: %r", key, code, exc)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Không kiểm tra được file CV, thử lại sau."
        ) from exc
    return True


def _page_link(request: Request, page: int) -> str:
    # Đường dẫn tương đối: sau CloudFront → API Gateway → ALB, host/scheme service nhìn thấy là
    # của ALB nội bộ (http), link tuyệt đối sẽ sai. Frontend gọi cùng domain nên dùng thẳng được.
    url = request.url.include_query_params(page=page)
    return f"{url.path}?{url.query}"


async def _paginate(
    session: AsyncSession, request: Request, conditions: list, page: int, page_size: int
) -> ApplicationPage:
    count = await session.scalar(select(func.count()).select_from(Application).where(*conditions))
    rows = await session.scalars(
        select(Application)
        .where(*conditions)
        .order_by(Application.applied_at.desc(), Application.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    has_next = page * page_size < count
    return ApplicationPage(
        count=count,
        next=_page_link(request, page + 1) if has_next else None,
        previous=_page_link(request, page - 1) if page > 1 else None,
        results=[ApplicationOut.model_validate(row) for row in rows],
    )


async def _get_visible(
    session: AsyncSession, application_id: uuid.UUID, user: CurrentUser, *, lock: bool = False
) -> Application:
    """Hồ sơ mà người gọi là ứng viên đã nộp hoặc nhà tuyển dụng của tin; ngược lại 404."""
    query = (
        select(Application)
        .where(Application.id == application_id)
        .options(selectinload(Application.history))
    )
    if lock:
        query = query.with_for_update()
    application = await session.scalar(query)
    if application is None or user.sub not in (application.candidate_id, application.employer_id):
        raise _not_found()
    return application


async def _employer_email(clients: ServiceClients, employer_id: uuid.UUID) -> str | None:
    """Email nhà tuyển dụng cho sự kiện ApplicationSubmitted (Lambda ngoài VPC không tự lấy được).

    Hồ sơ đã lưu rồi nên User Service lỗi không được làm hỏng request: gửi `null`
    (Lambda chỉ lưu thông báo in-app, không gửi email).
    """
    try:
        employer = await clients.get_user(employer_id)
    except DependencyUnavailable:
        logger.warning(
            "Không lấy được email nhà tuyển dụng %s, sự kiện gửi không kèm email", employer_id
        )
        return None
    return (employer.email or None) if employer is not None else None


Page = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=50)]


# ---------- Routes (đường dẫn cố định khai báo trước /{id}) ----------


@router.post(
    "", status_code=status.HTTP_201_CREATED, response_model=ApplicationOut, tags=["candidate"]
)
async def create_application(
    body: ApplicationCreate,
    user: CandidateDep,
    session: SessionDep,
    clients: ClientsDep,
    s3: S3Dep,
    publisher: PublisherDep,
):
    if not body.cv_key.startswith(f"cv/{user.sub}/"):
        raise _bad_request("CV không hợp lệ, hãy upload lại.")

    duplicate = await session.scalar(
        select(Application.id).where(
            Application.job_id == body.job_id, Application.candidate_id == user.sub
        )
    )
    if duplicate is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Bạn đã nộp hồ sơ vào tin này.")

    job = await clients.get_job(body.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy tin tuyển dụng.")
    if job.status != "Open" or (job.deadline is not None and job.deadline < _today_vietnam()):
        raise _bad_request("Tin tuyển dụng không còn nhận hồ sơ.")

    if not settings.cv_bucket_name:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Chưa cấu hình bucket lưu file.")
    if not await _cv_exists(s3, body.cv_key):
        raise _bad_request("Không tìm thấy file CV, hãy upload lại.")

    candidate = await clients.get_user(user.sub)
    if candidate is None or not candidate.display_name:
        raise _bad_request("Bạn cần tạo hồ sơ ứng viên trước khi nộp.")

    now = _now()
    application = Application(
        job_id=job.id,
        job_title=job.title,
        employer_id=job.employer_id,
        candidate_id=user.sub,
        candidate_email=candidate.email,
        candidate_name=candidate.display_name,
        cv_key=body.cv_key,
        cover_letter=body.cover_letter,
        status=ApplicationStatus.PENDING,
        applied_at=now,
    )
    application.history.append(
        ApplicationStatusHistory(
            old_status=None,
            new_status=ApplicationStatus.PENDING,
            changed_by=user.sub,
            changed_at=now,
        )
    )
    session.add(application)
    try:
        await session.commit()
    except IntegrityError:
        # Hai request nộp cùng lúc: unique (job_id, candidate_id) chặn request thứ hai.
        await session.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Bạn đã nộp hồ sơ vào tin này.") from None

    result = ApplicationOut.model_validate(application)
    if publisher.enabled:
        employer_email = await _employer_email(clients, job.employer_id)
        await publisher.publish(events.application_submitted(application, employer_email))
    return result


@router.get("/mine", response_model=ApplicationPage, tags=["candidate"])
async def list_my_applications(
    request: Request,
    user: CandidateDep,
    session: SessionDep,
    status_filter: Annotated[ApplicationStatus | None, Query(alias="status")] = None,
    job_id: uuid.UUID | None = None,
    page: Page = 1,
    page_size: PageSize = 20,
):
    conditions = [Application.candidate_id == user.sub]
    if status_filter is not None:
        conditions.append(Application.status == status_filter)
    if job_id is not None:
        conditions.append(Application.job_id == job_id)
    return await _paginate(session, request, conditions, page, page_size)


class ApplicationStats(BaseModel):
    total: int
    by_status: dict[ApplicationStatus, int]


@router.get("/stats", response_model=ApplicationStats, tags=["admin"])
async def application_stats(_: AdminDep, session: SessionDep):
    rows = await session.execute(
        select(Application.status, func.count()).group_by(Application.status)
    )
    counts = {row[0]: row[1] for row in rows}
    by_status = {value: counts.get(value, 0) for value in ApplicationStatus}
    return ApplicationStats(total=sum(by_status.values()), by_status=by_status)


@router.get("/received", response_model=ApplicationPage, tags=["employer"])
async def list_received_applications(
    request: Request,
    user: EmployerDep,
    session: SessionDep,
    job_id: uuid.UUID | None = None,
    status_filter: Annotated[ApplicationStatus | None, Query(alias="status")] = None,
    page: Page = 1,
    page_size: PageSize = 20,
):
    conditions = [Application.employer_id == user.sub]
    if job_id is not None:
        conditions.append(Application.job_id == job_id)
    if status_filter is not None:
        conditions.append(Application.status == status_filter)
    return await _paginate(session, request, conditions, page, page_size)


# Tham số đường dẫn tên `id` như OpenAPI, để lỗi ID sai định dạng trả 400 {"id": [...]}.
@router.get("/{id}", response_model=ApplicationDetailOut, tags=["shared"])
async def get_application(id: uuid.UUID, user: CurrentUserDep, session: SessionDep):
    return ApplicationDetailOut.model_validate(await _get_visible(session, id, user))


@router.patch("/{id}/status", response_model=ApplicationDetailOut, tags=["employer"])
async def update_application_status(
    id: uuid.UUID,
    body: StatusUpdate,
    user: CurrentUserDep,
    session: SessionDep,
    publisher: PublisherDep,
):
    application = await _get_visible(session, id, user, lock=True)
    # Chỉ nhà tuyển dụng của tin được đổi; ứng viên của hồ sơ cũng nhận 404 như người ngoài.
    if application.employer_id != user.sub:
        raise _not_found()

    old_status = application.status
    new_status = ApplicationStatus(body.status)
    if new_status not in ALLOWED_TRANSITIONS[old_status]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Không đổi được trạng thái từ {old_status.value} sang {new_status.value}.",
        )

    now = _now()
    application.status = new_status
    application.updated_at = now
    application.history.append(
        ApplicationStatusHistory(
            old_status=old_status,
            new_status=new_status,
            changed_by=user.sub,
            note=body.note,
            changed_at=now,
        )
    )
    await session.commit()

    result = ApplicationDetailOut.model_validate(application)
    await publisher.publish(
        events.application_status_changed(
            application, old_status.value, new_status.value, body.note, now
        )
    )
    return result


@router.get("/{id}/cv", response_model=DownloadUrl, tags=["shared"])
async def get_application_cv_url(
    id: uuid.UUID, user: CurrentUserDep, session: SessionDep, s3: S3Dep
):
    application = await _get_visible(session, id, user)
    if not settings.cv_bucket_name:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Chưa cấu hình bucket lưu file.")
    url = await run_s3(
        s3.generate_presigned_url,
        "get_object",
        Params={"Bucket": settings.cv_bucket_name, "Key": application.cv_key},
        ExpiresIn=CV_URL_EXPIRES_IN,
    )
    return DownloadUrl(url=url, expires_in=CV_URL_EXPIRES_IN)
