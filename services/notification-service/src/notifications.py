"""Phần dùng chung của hai Lambda: cấu hình, bảng DynamoDB `notifications`, SES.

Thiết kế bảng: docs/db/notification-db.md. Client boto3 tạo một lần cho mỗi môi trường chạy
Lambda (tái sử dụng giữa các lần gọi); test thay bằng moto hoặc gán lại `_table` / `_ses`.

Biến môi trường:
  NOTIFICATIONS_TABLE     tên bảng (mặc định `notifications`)
  SES_SENDER_EMAIL        địa chỉ gửi đã xác minh trên SES; trống thì không gửi email (SKIPPED)
  FRONTEND_BASE_URL       domain web (CloudFront) để chèn link vào email; trống thì không chèn
  DYNAMODB_ENDPOINT_URL   chỉ dùng khi chạy với DynamoDB Local
  AWS_REGION              Lambda tự có sẵn
"""

import os
from datetime import UTC, datetime, timedelta

import boto3

TTL_DAYS = 90

# Loại thông báo lưu ở thuộc tính `type`.
APPLICATION_SUBMITTED = "APPLICATION_SUBMITTED"
APPLICATION_STATUS_CHANGED = "APPLICATION_STATUS_CHANGED"
INTERVIEW_CHANGED = "INTERVIEW_CHANGED"

# Trạng thái gửi email (`email_status`).
EMAIL_PENDING = "PENDING"
EMAIL_SENT = "SENT"
EMAIL_FAILED = "FAILED"
EMAIL_SKIPPED = "SKIPPED"

_table = None
_ses = None


def region() -> str:
    return os.environ.get("AWS_REGION", "ap-southeast-1")


def table_name() -> str:
    return os.environ.get("NOTIFICATIONS_TABLE", "notifications")


def sender_email() -> str:
    return os.environ.get("SES_SENDER_EMAIL", "").strip()


def frontend_base_url() -> str:
    return os.environ.get("FRONTEND_BASE_URL", "").strip().rstrip("/")


def get_table():
    global _table
    if _table is None:
        resource = boto3.resource(
            "dynamodb",
            region_name=region(),
            endpoint_url=os.environ.get("DYNAMODB_ENDPOINT_URL") or None,
        )
        _table = resource.Table(table_name())
    return _table


def get_ses():
    global _ses
    if _ses is None:
        _ses = boto3.client("ses", region_name=region())
    return _ses


def reset_clients() -> None:
    """Cho test: tạo lại client ở lần dùng sau (ví dụ sau khi bật moto)."""
    global _table, _ses
    _table = None
    _ses = None


def utc_now() -> datetime:
    return datetime.now(UTC)


def iso_z(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def expires_at(moment: datetime) -> int:
    return int((moment + timedelta(days=TTL_DAYS)).timestamp())
