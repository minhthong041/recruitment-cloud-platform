import copy
import json
from pathlib import Path

import notifications
import pytest
from botocore.exceptions import ClientError, EndpointConnectionError
from moto.core import DEFAULT_ACCOUNT_ID
from moto.ses.models import ses_backends

import sqs_consumer
from sqs_consumer import lambda_handler
from tests.conftest import REGION, SENDER

EVENTS_DIR = Path(__file__).resolve().parents[3] / "docs" / "events"


def _example(name):
    schema = json.loads((EVENTS_DIR / name).read_text(encoding="utf-8"))
    return copy.deepcopy(schema["examples"][0])


def submitted():
    return _example("application-submitted.schema.json")


def status_changed():
    return _example("application-status-changed.schema.json")


def interview_changed(action="Scheduled"):
    event = _example("interview-changed.schema.json")
    event["data"]["action"] = action
    if action in ("Confirmed", "Declined"):
        event["data"]["recipient_id"] = event["data"]["employer_id"]
        event["data"]["recipient_email"] = "ntd@example.com"
    return event


def _record(message_id, body):
    if not isinstance(body, str):
        body = json.dumps(body, ensure_ascii=False)
    return {"messageId": message_id, "body": body}


def _run(*bodies):
    records = [_record(str(i), body) for i, body in enumerate(bodies, start=1)]
    return lambda_handler({"Records": records}, None)


def _items(table):
    return table.scan()["Items"]


def _sent_emails():
    return ses_backends[DEFAULT_ACCOUNT_ID][REGION].sent_messages


class FakeSes:
    """Thay SES để giả lập lỗi; `fail_with` là mã lỗi ClientError hoặc một exception."""

    def __init__(self, fail_with=None):
        self.fail_with = fail_with
        self.calls = []

    def send_email(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self.fail_with, Exception):
            raise self.fail_with
        if self.fail_with:
            raise ClientError({"Error": {"Code": self.fail_with, "Message": "loi"}}, "SendEmail")


# ---------- Luồng bình thường ----------


def test_submitted_event_saves_notification_and_emails_employer(aws):
    event = submitted()

    assert _run(event) == {"batchItemFailures": []}

    [item] = _items(aws)
    data = event["data"]
    assert item["user_id"] == data["recipient_id"]
    assert item["sk"] == f"{event['occurred_at']}#{event['event_id']}"
    assert item["notification_id"] == event["event_id"]
    assert item["type"] == "APPLICATION_SUBMITTED"
    assert item["title"] == "Có hồ sơ ứng tuyển mới"
    assert item["content"] == "Nguyễn Văn An đã nộp hồ sơ vào tin Backend Developer."
    assert item["link"] == f"/employer/applications/{data['application_id']}"
    assert item["data"]["candidate_name"] == "Nguyễn Văn An"
    assert "recipient_email" not in item["data"]
    assert item["is_read"] is False
    assert item["unread_user_id"] == item["user_id"]
    assert item["email_status"] == "SENT"
    assert "email_error" not in item
    assert item["created_at"].endswith("Z")
    assert int(item["expires_at"]) > 0

    [email] = _sent_emails()
    assert email.source == SENDER
    assert email.destinations["ToAddresses"] == ["tuyen.dung@example.com"]
    assert email.subject == "Có hồ sơ ứng tuyển mới"
    assert f"https://web.example.com/employer/applications/{data['application_id']}" in email.body
    assert "JobStream" in email.body


def test_status_changed_event_notifies_candidate_with_note(aws):
    event = status_changed()

    assert _run(event) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["user_id"] == event["data"]["candidate_id"]
    assert item["type"] == "APPLICATION_STATUS_CHANGED"
    assert item["title"] == "Hồ sơ của bạn đã được duyệt"
    assert "Backend Developer" in item["content"]
    assert "Đã duyệt" in item["content"]
    assert "Mời bạn phỏng vấn lúc 9h sáng thứ Hai." in item["content"]
    assert item["data"]["old_status"] == "Reviewed"
    assert item["data"]["new_status"] == "Approved"
    assert item["link"] == "/candidate/applications"
    [email] = _sent_emails()
    assert email.destinations["ToAddresses"] == ["ung.vien@example.com"]


def test_interview_scheduled_notifies_candidate_in_vietnam_time(aws):
    event = interview_changed()

    assert _run(event) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["user_id"] == event["data"]["candidate_id"]
    assert item["type"] == "INTERVIEW_CHANGED"
    assert item["title"] == "Bạn có lịch phỏng vấn mới"
    # 02:00Z = 09:00 giờ Việt Nam
    assert "09:00 28/12/2026 (giờ Việt Nam)" in item["content"]
    assert "https://meet.google.com/abc-defg-hij" in item["content"]
    assert item["data"]["action"] == "Scheduled"
    assert item["data"]["duration_minutes"] == 60
    assert "new_status" not in item["data"]
    assert item["link"] == "/candidate/applications"
    [email] = _sent_emails()
    assert email.destinations["ToAddresses"] == ["ung.vien@example.com"]


@pytest.mark.parametrize(
    ("action", "title"),
    [
        ("Confirmed", "Ứng viên đã xác nhận lịch phỏng vấn"),
        ("Declined", "Ứng viên đã từ chối lịch phỏng vấn"),
    ],
)
def test_interview_response_notifies_employer(aws, action, title):
    event = interview_changed(action)
    event["data"]["candidate_note"] = "Em xin dời sang chiều."

    assert _run(event) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["user_id"] == event["data"]["employer_id"]
    assert item["title"] == title
    assert "Nguyễn Văn An" in item["content"]
    assert "Lời nhắn: Em xin dời sang chiều." in item["content"]
    assert item["data"]["candidate_note"] == "Em xin dời sang chiều."
    assert item["link"] == f"/employer/applications/{event['data']['application_id']}"
    [email] = _sent_emails()
    assert email.destinations["ToAddresses"] == ["ntd@example.com"]


def test_interview_cancelled_message(aws):
    assert _run(interview_changed("Cancelled")) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["title"] == "Lịch phỏng vấn của bạn đã bị hủy"
    assert "đã bị hủy" in item["content"]


def test_null_email_only_saves_in_app_notification(aws):
    event = submitted()
    event["data"]["recipient_email"] = None

    assert _run(event) == {"batchItemFailures": []}

    assert _items(aws)[0]["email_status"] == "SKIPPED"
    assert _sent_emails() == []


def test_without_sender_email_is_skipped(aws, monkeypatch):
    monkeypatch.setenv("SES_SENDER_EMAIL", "")

    assert _run(status_changed()) == {"batchItemFailures": []}

    assert _items(aws)[0]["email_status"] == "SKIPPED"
    assert _sent_emails() == []


# ---------- Idempotent ----------


def test_duplicate_message_is_saved_and_emailed_once(aws):
    event = submitted()

    assert _run(event, event) == {"batchItemFailures": []}
    assert _run(event) == {"batchItemFailures": []}

    assert len(_items(aws)) == 1
    assert len(_sent_emails()) == 1


def test_redelivery_after_email_failure_retries_email_only(aws, monkeypatch):
    event = submitted()
    monkeypatch.setattr(notifications, "_ses", FakeSes(fail_with="Throttling"))

    assert _run(event) == {"batchItemFailures": [{"itemIdentifier": "1"}]}
    [item] = _items(aws)
    assert item["email_status"] == "FAILED"
    assert item["email_error"].startswith("Throttling")

    monkeypatch.setattr(notifications, "_ses", None)  # SES (moto) hoạt động lại
    assert _run(event) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["email_status"] == "SENT"
    assert "email_error" not in item
    assert len(_sent_emails()) == 1


def test_connection_error_is_retried(aws, monkeypatch):
    ses = FakeSes(fail_with=EndpointConnectionError(endpoint_url="https://email"))
    monkeypatch.setattr(notifications, "_ses", ses)

    assert _run(submitted()) == {"batchItemFailures": [{"itemIdentifier": "1"}]}
    assert _items(aws)[0]["email_status"] == "FAILED"


def test_permanent_ses_rejection_is_not_retried(aws, monkeypatch):
    monkeypatch.setattr(notifications, "_ses", FakeSes(fail_with="MessageRejected"))

    assert _run(submitted()) == {"batchItemFailures": []}

    [item] = _items(aws)
    assert item["email_status"] == "FAILED"
    assert item["email_error"].startswith("MessageRejected")


# ---------- Message lỗi ----------


def _without(field):
    event = submitted()
    del event["data"][field]
    return event


@pytest.mark.parametrize(
    "body",
    [
        "khong phai json",
        json.dumps([1, 2]),
        {**submitted(), "event_type": "Unknown"},
        {**submitted(), "version": 2},
        {**submitted(), "event_id": "abc"},
        {**submitted(), "occurred_at": "2026-11-19T08:30:00+00:00"},
        _without("recipient_email"),
        _without("candidate_name"),
        _without("job_title"),
        {**submitted(), "data": {**submitted()["data"], "recipient_id": "not-a-uuid"}},
        {**submitted(), "data": {**submitted()["data"], "recipient_email": "khong-co-a-cong"}},
        {**status_changed(), "data": {**status_changed()["data"], "new_status": "Done"}},
        {**interview_changed(), "data": {**interview_changed()["data"], "action": "Moved"}},
        {
            **interview_changed(),
            "data": {**interview_changed()["data"], "scheduled_at": "2026-12-28T09:00:00+07:00"},
        },
        {**interview_changed(), "data": {**interview_changed()["data"], "duration_minutes": 5}},
        {**interview_changed(), "data": {**interview_changed()["data"], "mode": "Phone"}},
        {**interview_changed(), "data": {**interview_changed()["data"], "candidate_note": 123}},
        {**interview_changed(), "data": {**interview_changed()["data"], "location": ""}},
    ],
    ids=[
        "not-json",
        "not-object",
        "unknown-type",
        "unknown-version",
        "bad-event-id",
        "offset-not-z",
        "missing-email-key",
        "missing-candidate-name",
        "missing-job-title",
        "bad-recipient",
        "bad-email",
        "bad-status",
        "bad-interview-action",
        "interview-time-not-z",
        "bad-duration",
        "bad-mode",
        "bad-candidate-note",
        "empty-location",
    ],
)
def test_invalid_message_is_reported_and_not_saved(aws, body):
    assert _run(body) == {"batchItemFailures": [{"itemIdentifier": "1"}]}
    assert _items(aws) == []


def test_recipient_must_match_event_role(aws):
    event = status_changed()
    event["data"]["recipient_id"] = event["data"]["employer_id"]

    assert _run(event) == {"batchItemFailures": [{"itemIdentifier": "1"}]}


def test_interview_response_must_go_to_employer(aws):
    event = interview_changed("Confirmed")
    event["data"]["recipient_id"] = event["data"]["candidate_id"]

    assert _run(event) == {"batchItemFailures": [{"itemIdentifier": "1"}]}


def test_bad_message_does_not_fail_the_whole_batch(aws):
    good = submitted()
    other = status_changed()

    result = _run(good, {"event_type": "Unknown"}, other)

    assert result == {"batchItemFailures": [{"itemIdentifier": "2"}]}
    assert len(_items(aws)) == 2


def test_dynamodb_error_is_retried(aws, monkeypatch):
    monkeypatch.setenv("NOTIFICATIONS_TABLE", "bang-khong-ton-tai")
    notifications.reset_clients()

    assert _run(submitted()) == {"batchItemFailures": [{"itemIdentifier": "1"}]}
    assert _sent_emails() == []


def test_parse_event_accepts_schema_examples():
    assert sqs_consumer.parse_event(submitted())["event_type"] == "ApplicationSubmitted"
    assert sqs_consumer.parse_event(status_changed())["event_type"] == "ApplicationStatusChanged"
