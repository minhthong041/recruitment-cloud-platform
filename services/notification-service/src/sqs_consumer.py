"""Lambda được kích hoạt bởi Amazon SQS khi có sự kiện về hồ sơ ứng tuyển.

Mỗi message (định dạng: docs/events/*.schema.json) thành một thông báo in-app trong bảng DynamoDB
`notifications` và một email qua SES gửi cho người nhận. Cách xử lý idempotent theo
docs/db/notification-db.md:

1. Key lấy từ sự kiện (`user_id = recipient_id`, `sk = occurred_at#event_id`), nên message
   giao lại vẫn ra cùng key.
2. `PutItem` có điều kiện `attribute_not_exists(sk)`. Item đã có: email `SENT`/`SKIPPED` thì bỏ qua
   message, `PENDING`/`FAILED` (lần trước lỗi giữa chừng) thì gửi lại email.
3. Gửi email rồi cập nhật `email_status`.

Trả về `batchItemFailures` để SQS chỉ giao lại các message lỗi (cần bật ReportBatchItemFailures
trên event source mapping); message lỗi nhiều lần vào DLQ. Message sai định dạng cũng được báo lỗi
(để vào DLQ và bật Alarm) nhưng không làm hỏng các message khác trong lô.
"""

import json
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone

import notifications as n
from botocore.exceptions import BotoCoreError, ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

SUPPORTED_EVENTS = {"ApplicationSubmitted", "ApplicationStatusChanged", "InterviewChanged"}
SUPPORTED_VERSION = 1

# Lỗi SES gửi lại cũng không khỏi (địa chỉ chưa xác minh khi còn sandbox, domain gửi chưa xác minh):
# ghi FAILED rồi bỏ qua, không để message quay vòng tới DLQ.
PERMANENT_SES_ERRORS = {"MessageRejected", "MailFromDomainNotVerifiedException"}

OCCURRED_AT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")

COMMON_FIELDS = ("application_id", "job_id", "candidate_id", "employer_id", "recipient_id")
STATUS_LABELS = {
    "Pending": "Chờ xem",
    "Reviewed": "Đã xem",
    "Interviewing": "Phỏng vấn",
    "Approved": "Đã duyệt",
    "Rejected": "Từ chối",
}
STATUS_TITLES = {
    "Reviewed": "Nhà tuyển dụng đã xem hồ sơ của bạn",
    "Interviewing": "Bạn được mời phỏng vấn",
    "Approved": "Hồ sơ của bạn đã được duyệt",
    "Rejected": "Hồ sơ của bạn chưa phù hợp",
}

VIETNAM_TZ = timezone(timedelta(hours=7))
# action → (người nhận là ứng viên?, tiêu đề).
# Đặt/đổi/hủy do nhà tuyển dụng làm; xác nhận/từ chối do ứng viên làm.
INTERVIEW_ACTIONS = {
    "Scheduled": (True, "Bạn có lịch phỏng vấn mới"),
    "Rescheduled": (True, "Lịch phỏng vấn của bạn đã thay đổi"),
    "Cancelled": (True, "Lịch phỏng vấn của bạn đã bị hủy"),
    "Confirmed": (False, "Ứng viên đã xác nhận lịch phỏng vấn"),
    "Declined": (False, "Ứng viên đã từ chối lịch phỏng vấn"),
}
INTERVIEW_MODES = {"Online": "trực tuyến", "Onsite": "trực tiếp"}


class InvalidMessage(ValueError):
    """Message không đúng hợp đồng trong docs/events; giao lại cũng không khỏi."""


def lambda_handler(event, context):
    failures = []
    for record in event.get("Records", []):
        message_id = record.get("messageId")
        try:
            process_event(json.loads(record["body"]))
        except (InvalidMessage, json.JSONDecodeError, KeyError, TypeError) as exc:
            logger.error("Message %s sai dinh dang: %s", message_id, exc)
            failures.append({"itemIdentifier": message_id})
        except Exception:
            logger.exception("Khong xu ly duoc message %s", message_id)
            failures.append({"itemIdentifier": message_id})
    return {"batchItemFailures": failures}


def process_event(message: dict) -> None:
    event = parse_event(message)
    item = build_item(event, n.utc_now())
    email_status = save_notification(item)
    if email_status in (n.EMAIL_SENT, n.EMAIL_SKIPPED):
        return
    send_email(item, event["data"]["recipient_email"])


# ---------- Kiểm tra message ----------


def _require_uuid(data: dict, field: str) -> None:
    try:
        uuid.UUID(str(data[field]))
    except (KeyError, ValueError) as exc:
        raise InvalidMessage(f"Thieu hoac sai {field}") from exc


def _require_text(data: dict, field: str) -> None:
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise InvalidMessage(f"Thieu {field}")


def parse_event(message) -> dict:
    """Kiểm tra các trường Lambda cần (bản rút gọn của JSON Schema, không cần thư viện ngoài)."""
    if not isinstance(message, dict):
        raise InvalidMessage("Body khong phai object JSON")
    event_type = message.get("event_type")
    if event_type not in SUPPORTED_EVENTS:
        raise InvalidMessage(f"Loai su kien khong ho tro: {event_type}")
    if message.get("version") != SUPPORTED_VERSION:
        raise InvalidMessage(f"Phien ban khong ho tro: {message.get('version')}")
    _require_uuid(message, "event_id")
    occurred_at = message.get("occurred_at")
    if not isinstance(occurred_at, str) or not OCCURRED_AT.match(occurred_at):
        raise InvalidMessage("occurred_at phai la ISO 8601 UTC ket thuc bang Z")

    data = message.get("data")
    if not isinstance(data, dict):
        raise InvalidMessage("Thieu data")
    for field in COMMON_FIELDS:
        _require_uuid(data, field)
    _require_text(data, "job_title")
    if "recipient_email" not in data:
        raise InvalidMessage("Thieu recipient_email")
    email = data["recipient_email"]
    if email is not None and (not isinstance(email, str) or "@" not in email):
        raise InvalidMessage("recipient_email khong hop le")

    if event_type == "InterviewChanged":
        expected_recipient = _parse_interview(data)
    else:
        expected_recipient = _parse_status_change(event_type, data)
    if data["recipient_id"] != expected_recipient:
        raise InvalidMessage("recipient_id khong khop nguoi nhan cua su kien")
    return message


def _parse_status_change(event_type: str, data: dict) -> str:
    if data.get("new_status") not in STATUS_LABELS:
        raise InvalidMessage(f"new_status khong hop le: {data.get('new_status')}")
    if event_type == "ApplicationSubmitted":
        _require_text(data, "candidate_name")
        return data["employer_id"]
    if data.get("old_status") not in STATUS_LABELS:
        raise InvalidMessage(f"old_status khong hop le: {data.get('old_status')}")
    return data["candidate_id"]


def _parse_interview(data: dict) -> str:
    action = data.get("action")
    if action not in INTERVIEW_ACTIONS:
        raise InvalidMessage(f"action khong hop le: {action}")
    _require_text(data, "candidate_name")
    _require_text(data, "location")
    scheduled_at = data.get("scheduled_at")
    if not isinstance(scheduled_at, str) or not OCCURRED_AT.match(scheduled_at):
        raise InvalidMessage("scheduled_at phai la ISO 8601 UTC ket thuc bang Z")
    duration = data.get("duration_minutes")
    if not isinstance(duration, int) or isinstance(duration, bool) or not 15 <= duration <= 480:
        raise InvalidMessage("duration_minutes khong hop le")
    if data.get("mode") not in INTERVIEW_MODES:
        raise InvalidMessage(f"mode khong hop le: {data.get('mode')}")
    note = data.get("candidate_note")
    if note is not None and (not isinstance(note, str) or len(note) > 1000):
        raise InvalidMessage("candidate_note phai la chuoi toi da 1000 ky tu hoac null")
    to_candidate = INTERVIEW_ACTIONS[action][0]
    return data["candidate_id"] if to_candidate else data["employer_id"]


# ---------- Nội dung thông báo ----------


def vietnam_time(utc_text: str) -> str:
    """`2026-12-28T02:00:00Z` → `09:00 28/12/2026` (giờ Việt Nam)."""
    moment = datetime.fromisoformat(utc_text.replace("Z", "+00:00")).astimezone(VIETNAM_TZ)
    return moment.strftime("%H:%M %d/%m/%Y")


def describe_interview(data: dict) -> dict:
    action = data["action"]
    to_candidate, title = INTERVIEW_ACTIONS[action]
    when = f"{vietnam_time(data['scheduled_at'])} (giờ Việt Nam)"
    job_title = data["job_title"]
    if action == "Cancelled":
        content = f"Lịch phỏng vấn vị trí {job_title} lúc {when} đã bị hủy."
    elif to_candidate:
        mode = INTERVIEW_MODES[data["mode"]]
        content = (
            f"Phỏng vấn vị trí {job_title} lúc {when}, {data['duration_minutes']} phút, "
            f"hình thức {mode}: {data['location']}. Vui lòng xác nhận lịch."
        )
    else:
        verb = "xác nhận" if action == "Confirmed" else "từ chối"
        content = (
            f"{data['candidate_name']} đã {verb} lịch phỏng vấn vị trí {job_title} lúc {when}."
        )
        note = (data.get("candidate_note") or "").strip()
        if note:
            content += f" Lời nhắn: {note}"
    link = (
        "/candidate/applications"
        if to_candidate
        else f"/employer/applications/{data['application_id']}"
    )
    return {"type": n.INTERVIEW_CHANGED, "title": title, "content": content, "link": link}


def describe(event: dict) -> dict:
    """Loại, tiêu đề, nội dung và link (đường dẫn trên frontend) của thông báo."""
    data = event["data"]
    job_title = data["job_title"]
    if event["event_type"] == "InterviewChanged":
        return describe_interview(data)
    if event["event_type"] == "ApplicationSubmitted":
        return {
            "type": n.APPLICATION_SUBMITTED,
            "title": "Có hồ sơ ứng tuyển mới",
            "content": f"{data['candidate_name']} đã nộp hồ sơ vào tin {job_title}.",
            "link": f"/employer/applications/{data['application_id']}",
        }

    new_status = data["new_status"]
    content = (
        f"Hồ sơ ứng tuyển vị trí {job_title} đã chuyển sang trạng thái {STATUS_LABELS[new_status]}."
    )
    note = (data.get("note") or "").strip()
    if note:
        content += f" Lời nhắn của nhà tuyển dụng: {note}"
    return {
        "type": n.APPLICATION_STATUS_CHANGED,
        "title": STATUS_TITLES.get(new_status, "Hồ sơ của bạn vừa được cập nhật"),
        "content": content,
        "link": "/candidate/applications",
    }


def build_item(event: dict, now) -> dict:
    data = event["data"]
    user_id = data["recipient_id"]
    email_status = n.EMAIL_PENDING
    if not data["recipient_email"] or not n.sender_email():
        email_status = n.EMAIL_SKIPPED
    shown_data = {
        "application_id": data["application_id"],
        "job_id": data["job_id"],
        "job_title": data["job_title"],
    }
    if event["event_type"] == "InterviewChanged":
        for field in ("action", "scheduled_at", "duration_minutes", "mode", "location"):
            shown_data[field] = data[field]
    else:
        shown_data["old_status"] = data.get("old_status")
        shown_data["new_status"] = data["new_status"]
    if "candidate_name" in data:
        shown_data["candidate_name"] = data["candidate_name"]
    for field in ("note", "candidate_note"):
        if data.get(field):
            shown_data[field] = data[field]
    return {
        "user_id": user_id,
        "sk": f"{event['occurred_at']}#{event['event_id']}",
        "notification_id": event["event_id"],
        **describe(event),
        "data": shown_data,  # không lưu email người nhận
        "is_read": False,
        "unread_user_id": user_id,
        "email_status": email_status,
        "created_at": n.iso_z(now),
        "expires_at": n.expires_at(now),
    }


# ---------- DynamoDB ----------


def save_notification(item: dict) -> str | None:
    """Ghi item mới, trả `email_status` để quyết định có gửi email không.

    Item đã có (message giao lại) thì trả `email_status` đang lưu.
    """
    table = n.get_table()
    try:
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(sk)")
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        existing = table.get_item(
            Key={"user_id": item["user_id"], "sk": item["sk"]}, ConsistentRead=True
        ).get("Item", {})
        logger.info(
            "Thong bao %s da ton tai (email_status=%s)",
            item["notification_id"],
            existing.get("email_status"),
        )
        return existing.get("email_status")
    return item["email_status"]


def _set_email_status(item: dict, status: str, error: str | None = None) -> None:
    key = {"user_id": item["user_id"], "sk": item["sk"]}
    if error is None:
        n.get_table().update_item(
            Key=key,
            UpdateExpression="SET email_status = :s REMOVE email_error",
            ExpressionAttributeValues={":s": status},
        )
    else:
        n.get_table().update_item(
            Key=key,
            UpdateExpression="SET email_status = :s, email_error = :e",
            ExpressionAttributeValues={":s": status, ":e": error[:500]},
        )


# ---------- Email ----------


def email_body(item: dict) -> str:
    lines = ["Xin chào,", "", item["content"]]
    base_url = n.frontend_base_url()
    if base_url and item.get("link"):
        lines += ["", f"Xem chi tiết: {base_url}{item['link']}"]
    lines += ["", "Email tự động từ JobStream, vui lòng không trả lời."]
    return "\n".join(lines)


def send_email(item: dict, recipient: str) -> None:
    """Gửi email và ghi kết quả. Lỗi tạm thời ném lại để SQS giao lại message."""
    try:
        n.get_ses().send_email(
            Source=n.sender_email(),
            Destination={"ToAddresses": [recipient]},
            Message={
                "Subject": {"Data": item["title"], "Charset": "UTF-8"},
                "Body": {"Text": {"Data": email_body(item), "Charset": "UTF-8"}},
            },
        )
    except ClientError as exc:
        error = exc.response.get("Error", {})
        code = error.get("Code", "ClientError")
        _set_email_status(item, n.EMAIL_FAILED, f"{code}: {error.get('Message', '')}")
        if code in PERMANENT_SES_ERRORS:
            logger.warning("SES tu choi email cho thong bao %s: %s", item["notification_id"], code)
            return
        raise
    except BotoCoreError as exc:
        _set_email_status(item, n.EMAIL_FAILED, repr(exc))
        raise
    _set_email_status(item, n.EMAIL_SENT)
