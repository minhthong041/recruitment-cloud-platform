"""Lịch phỏng vấn của hồ sơ: xem, đặt, đổi, hủy (nhà tuyển dụng) và trả lời (ứng viên).

Theo docs/openapi/application-service.yaml (`/api/applications/{id}/interview*`). Mỗi thay đổi gửi
sự kiện `InterviewChanged` sau commit (docs/events/interview-changed.schema.json).
Người không liên quan tới hồ sơ nhận 404 như các API hồ sơ khác.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app import events
from app.events import InterviewAction
from app.models import (
    Application,
    ApplicationStatus,
    ApplicationStatusHistory,
    Interview,
    InterviewMode,
    InterviewStatus,
)
from app.routers.applications import (
    ClientsDep,
    CurrentUserDep,
    PublisherDep,
    SessionDep,
    _employer_email,
    _get_visible,
    _not_found,
    _now,
)

router = APIRouter()

S = ApplicationStatus
CLOSED_STATUSES = {S.APPROVED, S.REJECTED}


# ---------- Schemas ----------


def _must_be_future(value: datetime | None) -> datetime | None:
    if value is not None and value <= _now():
        raise ValueError("Giờ phỏng vấn phải ở tương lai.")
    # Lưu và trả về theo UTC (frontend tự đổi sang giờ Việt Nam).
    return value.astimezone(UTC) if value is not None else None


def _strip_location(value: str | None) -> str | None:
    # min_length=1 vẫn nhận chuỗi chỉ có dấu cách → bỏ khoảng trắng hai đầu rồi kiểm lại.
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ValueError("Địa điểm không được để trống.")
    return value


class InterviewCreate(BaseModel):
    scheduled_at: AwareDatetime
    duration_minutes: int = Field(ge=15, le=480)
    mode: InterviewMode
    location: str = Field(min_length=1, max_length=500)
    note: str | None = Field(default=None, max_length=1000)

    _future = field_validator("scheduled_at")(_must_be_future)
    _location = field_validator("location")(_strip_location)


class InterviewUpdate(BaseModel):
    # Mặc định None chỉ để biết trường nào không gửi; gửi `null` cho trường bắt buộc vẫn bị 400.
    scheduled_at: AwareDatetime = None
    duration_minutes: int = Field(default=None, ge=15, le=480)
    mode: InterviewMode = None
    location: str = Field(default=None, min_length=1, max_length=500)
    note: str | None = Field(default=None, max_length=1000)

    _future = field_validator("scheduled_at")(_must_be_future)
    _location = field_validator("location")(_strip_location)


class InterviewResponse(BaseModel):
    accept: bool
    candidate_note: str | None = Field(default=None, max_length=1000)


class InterviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    application_id: uuid.UUID
    scheduled_at: datetime
    duration_minutes: int
    mode: InterviewMode
    location: str
    note: str | None
    status: InterviewStatus
    candidate_note: str | None
    created_at: datetime
    updated_at: datetime | None


# ---------- Helpers ----------


def _as_utc(moment: datetime) -> datetime:
    # SQLite trả datetime không có múi giờ; giá trị lưu là UTC.
    return moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment


def _field_error(field: str, message: str) -> RequestValidationError:
    # Đi qua handler chung nên trả 400 {field: [message]} như lỗi validate khác.
    return RequestValidationError([{"loc": ("body", field), "msg": message, "type": "value_error"}])


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail)


def _ensure_open(application: Application) -> None:
    if application.status in CLOSED_STATUSES:
        raise _conflict(f"Hồ sơ đã {application.status.value}, không đổi lịch phỏng vấn được.")


async def _application_for(session, id, user, *, employer: bool) -> Application:
    """Hồ sơ (đã khóa dòng) mà người gọi là nhà tuyển dụng của tin hoặc ứng viên; ngược lại 404."""
    application = await _get_visible(session, id, user, lock=True)
    owner = application.employer_id if employer else application.candidate_id
    if owner != user.sub:
        raise _not_found()
    return application


async def _active_interview(session, application_id: uuid.UUID) -> Interview | None:
    return await session.scalar(
        select(Interview).where(
            Interview.application_id == application_id,
            Interview.status != InterviewStatus.CANCELLED,
        )
    )


def _no_interview() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Hồ sơ chưa có lịch phỏng vấn.")


async def _publish(publisher, clients, application, interview, action, now) -> None:
    if not publisher.enabled:
        return
    employer_email = None
    if action in events.EMPLOYER_ACTIONS:
        employer_email = await _employer_email(clients, application.employer_id)
    await publisher.publish(
        events.interview_changed(application, interview, action, now, employer_email)
    )


# ---------- Routes ----------


@router.get("/{id}/interview", response_model=InterviewOut, tags=["shared"])
async def get_interview(id: uuid.UUID, user: CurrentUserDep, session: SessionDep):
    await _get_visible(session, id, user)
    # Ưu tiên lịch chưa hủy; không có thì lịch hủy gần nhất.
    interview = await session.scalar(
        select(Interview)
        .where(Interview.application_id == id)
        .order_by(
            (Interview.status == InterviewStatus.CANCELLED).asc(),
            Interview.created_at.desc(),
        )
        .limit(1)
    )
    if interview is None:
        raise _no_interview()
    return interview


@router.post(
    "/{id}/interview",
    status_code=status.HTTP_201_CREATED,
    response_model=InterviewOut,
    tags=["employer"],
)
async def create_interview(
    id: uuid.UUID,
    body: InterviewCreate,
    user: CurrentUserDep,
    session: SessionDep,
    clients: ClientsDep,
    publisher: PublisherDep,
):
    application = await _application_for(session, id, user, employer=True)
    _ensure_open(application)
    if await _active_interview(session, id) is not None:
        raise _conflict("Hồ sơ đã có lịch phỏng vấn, hãy đổi hoặc hủy lịch cũ.")

    now = _now()
    interview = Interview(
        application_id=id,
        scheduled_at=body.scheduled_at,
        duration_minutes=body.duration_minutes,
        mode=body.mode,
        location=body.location,
        note=body.note,
        status=InterviewStatus.PROPOSED,
        created_at=now,
    )
    session.add(interview)
    if application.status != S.INTERVIEWING:
        application.history.append(
            ApplicationStatusHistory(
                old_status=application.status,
                new_status=S.INTERVIEWING,
                changed_by=user.sub,
                note=body.note,
                changed_at=now,
            )
        )
        application.status = S.INTERVIEWING
        application.updated_at = now
    try:
        await session.commit()
    except IntegrityError:
        # Hai request đặt lịch cùng lúc: unique index lịch chưa hủy chặn request thứ hai.
        await session.rollback()
        raise _conflict("Hồ sơ đã có lịch phỏng vấn, hãy đổi hoặc hủy lịch cũ.") from None

    result = InterviewOut.model_validate(interview)
    await _publish(publisher, clients, application, interview, InterviewAction.SCHEDULED, now)
    return result


def _is_rescheduled(interview: Interview, changes: dict) -> bool:
    """Chỉ đổi giờ, thời lượng, hình thức hoặc địa điểm mới là dời lịch; đổi `note` thì không."""

    def current(field: str):
        value = getattr(interview, field)
        return _as_utc(value) if field == "scheduled_at" else value

    return any(current(field) != value for field, value in changes.items() if field != "note")


@router.patch("/{id}/interview", response_model=InterviewOut, tags=["employer"])
async def update_interview(
    id: uuid.UUID,
    body: InterviewUpdate,
    user: CurrentUserDep,
    session: SessionDep,
    clients: ClientsDep,
    publisher: PublisherDep,
):
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise RequestValidationError(
            [{"loc": ("body",), "msg": "Gửi ít nhất một trường cần đổi.", "type": "value_error"}]
        )

    application = await _application_for(session, id, user, employer=True)
    _ensure_open(application)
    interview = await _active_interview(session, id)
    if interview is None:
        raise _no_interview()
    if "mode" in changes and changes["mode"] != interview.mode and "location" not in changes:
        raise _field_error("location", "Đổi hình thức phỏng vấn thì phải gửi lại địa điểm.")

    now = _now()

    rescheduled = _is_rescheduled(interview, changes)
    for field, value in changes.items():
        setattr(interview, field, value)
    if rescheduled:
        # Lịch đã đổi: ứng viên phải xác nhận lại.
        interview.status = InterviewStatus.PROPOSED
        interview.candidate_note = None
    interview.updated_at = now
    await session.commit()

    result = InterviewOut.model_validate(interview)
    if rescheduled:
        await _publish(publisher, clients, application, interview, InterviewAction.RESCHEDULED, now)
    return result


@router.post("/{id}/interview/cancel", response_model=InterviewOut, tags=["employer"])
async def cancel_interview(
    id: uuid.UUID,
    user: CurrentUserDep,
    session: SessionDep,
    clients: ClientsDep,
    publisher: PublisherDep,
):
    application = await _application_for(session, id, user, employer=True)
    _ensure_open(application)
    interview = await _active_interview(session, id)
    if interview is None:
        raise _no_interview()

    now = _now()
    interview.status = InterviewStatus.CANCELLED
    interview.updated_at = now
    await session.commit()

    result = InterviewOut.model_validate(interview)
    await _publish(publisher, clients, application, interview, InterviewAction.CANCELLED, now)
    return result


@router.post("/{id}/interview/response", response_model=InterviewOut, tags=["candidate"])
async def respond_interview(
    id: uuid.UUID,
    body: InterviewResponse,
    user: CurrentUserDep,
    session: SessionDep,
    clients: ClientsDep,
    publisher: PublisherDep,
):
    application = await _application_for(session, id, user, employer=False)
    _ensure_open(application)
    interview = await _active_interview(session, id)
    if interview is None:
        raise _no_interview()
    if interview.status != InterviewStatus.PROPOSED:
        raise _conflict("Bạn đã trả lời lịch phỏng vấn này.")
    now = _now()
    if _as_utc(interview.scheduled_at) <= now:
        raise _conflict("Lịch phỏng vấn đã qua giờ, không trả lời được nữa.")

    interview.status = InterviewStatus.CONFIRMED if body.accept else InterviewStatus.DECLINED
    interview.candidate_note = body.candidate_note
    interview.updated_at = now
    await session.commit()

    result = InterviewOut.model_validate(interview)
    action = InterviewAction.CONFIRMED if body.accept else InterviewAction.DECLINED
    await _publish(publisher, clients, application, interview, action, now)
    return result
