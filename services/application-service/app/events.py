"""Gửi sự kiện hồ sơ ứng tuyển lên SQS cho Lambda `sqs_consumer` của Notification Service.

Định dạng: docs/events/*.schema.json (body message là đúng một object JSON, không bọc thêm).
Chỉ gửi **sau khi commit**; gửi lỗi thì ghi log và bỏ qua, không làm hỏng request
(thông báo bị mất chấp nhận được ở phạm vi đồ án, có thể bổ sung Outbox sau).
Không cấu hình `SQS_QUEUE_URL` (chạy local) thì không gửi gì.

Trên AWS quyền `sqs:SendMessage` lấy từ task role. Test thay client bằng moto qua
`app.dependency_overrides[get_event_publisher]`.
"""

import asyncio
import enum
import json
import logging
import uuid
from datetime import UTC, datetime
from functools import lru_cache

import boto3
from botocore.config import Config

from app.config import settings
from app.models import Application, Interview

logger = logging.getLogger(__name__)

APPLICATION_SUBMITTED = "ApplicationSubmitted"
APPLICATION_STATUS_CHANGED = "ApplicationStatusChanged"
INTERVIEW_CHANGED = "InterviewChanged"
EVENT_VERSION = 1


def format_occurred_at(moment: datetime) -> str:
    """ISO 8601 UTC kết thúc bằng `Z`: schema từ chối `+00:00`, và đây là đầu sort key DynamoDB."""
    if moment.tzinfo is None:  # SQLite trả datetime không có múi giờ; giá trị lưu là UTC.
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _envelope(event_type: str, occurred_at: datetime, data: dict) -> dict:
    return {
        "event_id": str(uuid.uuid4()),
        "event_type": event_type,
        "version": EVENT_VERSION,
        "occurred_at": format_occurred_at(occurred_at),
        "data": data,
    }


def _common_data(application: Application) -> dict:
    return {
        "application_id": str(application.id),
        "job_id": str(application.job_id),
        "job_title": application.job_title,
        "candidate_id": str(application.candidate_id),
        "employer_id": str(application.employer_id),
    }


def application_submitted(application: Application, employer_email: str | None) -> dict:
    """Người nhận: nhà tuyển dụng. `employer_email = None` → Lambda chỉ lưu thông báo in-app."""
    return _envelope(
        APPLICATION_SUBMITTED,
        application.applied_at,
        {
            **_common_data(application),
            "candidate_name": application.candidate_name,
            "old_status": None,
            "new_status": "Pending",
            "recipient_id": str(application.employer_id),
            "recipient_email": employer_email,
        },
    )


def application_status_changed(
    application: Application,
    old_status: str,
    new_status: str,
    note: str | None,
    changed_at: datetime,
) -> dict:
    """Người nhận: ứng viên, email = `candidate_email` đã lưu lúc nộp."""
    return _envelope(
        APPLICATION_STATUS_CHANGED,
        changed_at,
        {
            **_common_data(application),
            "old_status": old_status,
            "new_status": new_status,
            "note": note,
            "recipient_id": str(application.candidate_id),
            "recipient_email": application.candidate_email or None,
        },
    )


class InterviewAction(enum.StrEnum):
    SCHEDULED = "Scheduled"
    RESCHEDULED = "Rescheduled"
    CANCELLED = "Cancelled"
    CONFIRMED = "Confirmed"
    DECLINED = "Declined"


# Nhà tuyển dụng đặt/đổi/hủy → báo ứng viên; ứng viên trả lời → báo nhà tuyển dụng.
EMPLOYER_ACTIONS = {InterviewAction.CONFIRMED, InterviewAction.DECLINED}


def interview_changed(
    application: Application,
    interview: Interview,
    action: InterviewAction,
    occurred_at: datetime,
    employer_email: str | None = None,
) -> dict:
    if action in EMPLOYER_ACTIONS:
        recipient_id, recipient_email = application.employer_id, employer_email
    else:
        recipient_id = application.candidate_id
        recipient_email = application.candidate_email or None
    return _envelope(
        INTERVIEW_CHANGED,
        occurred_at,
        {
            **_common_data(application),
            "candidate_name": application.candidate_name,
            "action": action.value,
            "scheduled_at": format_occurred_at(interview.scheduled_at),
            "duration_minutes": interview.duration_minutes,
            "mode": interview.mode.value,
            "location": interview.location,
            "candidate_note": interview.candidate_note,
            "recipient_id": str(recipient_id),
            "recipient_email": recipient_email,
        },
    )


def make_sqs_client():
    # Timeout ngắn và ít lần thử lại: request của người dùng đang chờ, gửi lỗi thì bỏ qua.
    return boto3.client(
        "sqs",
        region_name=settings.aws_region,
        config=Config(connect_timeout=2, read_timeout=3, retries={"max_attempts": 2}),
    )


class EventPublisher:
    def __init__(self, client=None):
        self._client = client

    @property
    def enabled(self) -> bool:
        return bool(settings.sqs_queue_url)

    def _sqs(self):
        if self._client is None:
            self._client = _shared_client()
        return self._client

    async def publish(self, message: dict) -> bool:
        """Gửi một sự kiện; trả False (và ghi log) nếu chưa cấu hình hoặc gửi lỗi, không ném lỗi."""
        if not self.enabled:
            logger.info("Chưa cấu hình SQS_QUEUE_URL, bỏ qua sự kiện %s", message["event_type"])
            return False
        try:
            await asyncio.to_thread(
                self._sqs().send_message,
                QueueUrl=settings.sqs_queue_url,
                MessageBody=json.dumps(message, ensure_ascii=False),
            )
        except Exception:
            # Lỗi bất kỳ (thiếu quyền, mất mạng, hàng đợi sai) đều không được làm hỏng request:
            # dữ liệu đã commit. event_id trong log để tra lại khi cần gửi bù.
            logger.exception(
                "Gửi sự kiện %s %s lên SQS lỗi",
                message["event_type"],
                message["event_id"],
            )
            return False
        return True


@lru_cache
def _shared_client():
    return make_sqs_client()


def get_event_publisher() -> EventPublisher:
    """FastAPI dependency."""
    return EventPublisher()
