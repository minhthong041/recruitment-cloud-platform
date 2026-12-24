"""Test API lịch phỏng vấn (`/api/applications/{id}/interview*`).

Dùng lại fixture `env` (SQLite hoặc API_TEST_DATABASE_URL, FakeClients, moto) của test_applications.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.clients import UserInfo
from tests import test_applications as base
from tests.test_applications import (
    CANDIDATE,
    EMPLOYER,
    OTHER_CANDIDATE,
    OTHER_EMPLOYER,
    _validate_event,
)

env = base.env  # dùng lại fixture

EMPLOYER_EMAIL = "ntd@example.com"


def _future(days=3):
    return (datetime.now(UTC) + timedelta(days=days)).replace(microsecond=0)


def _body(**overrides):
    body = {
        "scheduled_at": _future().isoformat(),
        "duration_minutes": 60,
        "mode": "Online",
        "location": "https://meet.google.com/abc-defg-hij",
        "note": "Chuẩn bị giới thiệu bản thân.",
    }
    body.update(overrides)
    return body


def _application(env, status=None):
    env.clients.users[EMPLOYER] = UserInfo(EMPLOYER, EMPLOYER_EMAIL, "Công ty A")
    response = env.apply(env.clients.add_job())
    assert response.status_code == 201
    application_id = response.json()["id"]
    if status:
        assert env.set_status(application_id, status).status_code == 200
    env.sent_events()  # bỏ sự kiện nộp/đổi trạng thái
    return application_id


def _url(application_id, suffix=""):
    return f"/api/applications/{application_id}/interview{suffix}"


def _employer(env, sub=EMPLOYER):
    return env.headers(sub, "employer")


def _candidate(env, sub=CANDIDATE):
    return env.headers(sub, "candidate")


def _schedule(env, application_id, **overrides):
    return env.client.post(_url(application_id), json=_body(**overrides), headers=_employer(env))


def _single_event(env):
    sent = env.sent_events()
    assert len(sent) == 1
    _validate_event(sent[0])
    return sent[0]


# ---------- POST (đặt lịch) ----------


def test_employer_schedules_interview_and_application_moves_to_interviewing(env):
    application_id = _application(env)
    scheduled_at = _future()

    response = _schedule(env, application_id, scheduled_at=scheduled_at.astimezone().isoformat())

    assert response.status_code == 201
    body = response.json()
    assert body["application_id"] == application_id
    assert body["status"] == "Proposed"
    assert body["mode"] == "Online"
    assert body["candidate_note"] is None
    assert datetime.fromisoformat(body["scheduled_at"]) == scheduled_at

    detail = env.client.get(f"/api/applications/{application_id}", headers=_candidate(env)).json()
    assert detail["status"] == "Interviewing"
    assert [h["new_status"] for h in detail["history"]] == ["Pending", "Interviewing"]

    event = _single_event(env)
    assert event["event_type"] == "InterviewChanged"
    assert event["data"]["action"] == "Scheduled"
    assert event["data"]["recipient_id"] == str(CANDIDATE)
    assert event["data"]["recipient_email"] == env.clients.users[CANDIDATE].email
    assert event["data"]["scheduled_at"] == scheduled_at.isoformat().replace("+00:00", "Z")


def test_scheduling_when_already_interviewing_keeps_history(env):
    application_id = _application(env, status="Interviewing")

    assert _schedule(env, application_id).status_code == 201

    detail = env.client.get(f"/api/applications/{application_id}", headers=_employer(env)).json()
    assert [h["new_status"] for h in detail["history"]] == ["Pending", "Interviewing"]


@pytest.mark.parametrize("closed", ["Approved", "Rejected"])
def test_cannot_schedule_closed_application(env, closed):
    application_id = _application(env, status=closed)

    response = _schedule(env, application_id)

    assert response.status_code == 409
    assert env.sent_events() == []


def test_second_active_interview_returns_409(env):
    application_id = _application(env)
    assert _schedule(env, application_id).status_code == 201

    assert _schedule(env, application_id).status_code == 409


def test_can_schedule_again_after_cancel(env):
    application_id = _application(env)
    assert _schedule(env, application_id).status_code == 201
    assert (
        env.client.post(_url(application_id, "/cancel"), headers=_employer(env)).status_code == 200
    )

    response = _schedule(env, application_id, mode="Onsite", location="Tầng 5, 12 Lê Lợi")

    assert response.status_code == 201
    current = env.client.get(_url(application_id), headers=_candidate(env)).json()
    assert current["id"] == response.json()["id"]
    assert current["status"] == "Proposed"


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"scheduled_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat()}, "scheduled_at"),
        ({"scheduled_at": "2030-01-01T09:00:00"}, "scheduled_at"),  # thiếu múi giờ
        ({"duration_minutes": 10}, "duration_minutes"),
        ({"duration_minutes": 481}, "duration_minutes"),
        ({"mode": "Phone"}, "mode"),
        ({"location": ""}, "location"),
        ({"location": "   "}, "location"),
    ],
)
def test_invalid_schedule_returns_400_by_field(env, overrides, field):
    application_id = _application(env)

    response = _schedule(env, application_id, **overrides)

    assert response.status_code == 400
    assert field in response.json()


@pytest.mark.parametrize(
    "headers",
    [
        lambda env: env.headers(OTHER_EMPLOYER, "employer"),
        lambda env: env.headers(CANDIDATE, "candidate"),
    ],
    ids=["other-employer", "candidate"],
)
def test_only_job_owner_can_schedule(env, headers):
    application_id = _application(env)

    response = env.client.post(_url(application_id), json=_body(), headers=headers(env))

    assert response.status_code == 404


def test_schedule_unknown_application_returns_404(env):
    response = env.client.post(_url(uuid.uuid4()), json=_body(), headers=_employer(env))

    assert response.status_code == 404


# ---------- GET ----------


def test_get_interview_visibility(env):
    application_id = _application(env)
    assert env.client.get(_url(application_id), headers=_candidate(env)).status_code == 404
    _schedule(env, application_id)

    assert env.client.get(_url(application_id), headers=_candidate(env)).status_code == 200
    assert env.client.get(_url(application_id), headers=_employer(env)).status_code == 200
    other = env.client.get(_url(application_id), headers=_candidate(env, OTHER_CANDIDATE))
    assert other.status_code == 404


def test_get_returns_latest_cancelled_when_no_active(env):
    application_id = _application(env)
    _schedule(env, application_id)
    env.client.post(_url(application_id, "/cancel"), headers=_employer(env))

    response = env.client.get(_url(application_id), headers=_candidate(env))

    assert response.status_code == 200
    assert response.json()["status"] == "Cancelled"


# ---------- PATCH (đổi lịch) ----------


def test_reschedule_resets_to_proposed(env):
    application_id = _application(env)
    _schedule(env, application_id)
    env.client.post(
        _url(application_id, "/response"),
        json={"accept": False, "candidate_note": "Em bận, xin dời sang chiều."},
        headers=_candidate(env),
    )
    env.sent_events()
    new_time = _future(days=5)

    response = env.client.patch(
        _url(application_id),
        json={"scheduled_at": new_time.isoformat(), "duration_minutes": 45},
        headers=_employer(env),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "Proposed"
    assert body["candidate_note"] is None
    assert body["duration_minutes"] == 45
    assert body["location"] == "https://meet.google.com/abc-defg-hij"
    assert body["updated_at"] is not None
    event = _single_event(env)
    data = event["data"]
    assert data["action"] == "Rescheduled"
    assert data["application_id"] == application_id
    assert data["recipient_id"] == str(CANDIDATE)
    assert data["recipient_email"] == env.clients.users[CANDIDATE].email
    assert data["scheduled_at"] == new_time.isoformat().replace("+00:00", "Z")
    assert data["duration_minutes"] == 45
    assert data["mode"] == "Online"
    assert data["location"] == "https://meet.google.com/abc-defg-hij"
    assert data["candidate_note"] is None


def test_note_only_update_keeps_response_and_sends_no_event(env):
    application_id = _application(env)
    first = _schedule(env, application_id).json()
    env.client.post(
        _url(application_id, "/response"),
        json={"accept": True, "candidate_note": "Em sẽ có mặt."},
        headers=_candidate(env),
    )
    env.sent_events()

    response = env.client.patch(
        _url(application_id),
        # Gửi lại giờ cũ kèm ghi chú mới: không phải dời lịch.
        json={"note": "Mang theo laptop.", "scheduled_at": first["scheduled_at"]},
        headers=_employer(env),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["note"] == "Mang theo laptop."
    assert body["status"] == "Confirmed"
    assert body["candidate_note"] == "Em sẽ có mặt."
    assert env.sent_events() == []


def test_reschedule_mode_requires_location(env):
    application_id = _application(env)
    _schedule(env, application_id)

    missing = env.client.patch(
        _url(application_id), json={"mode": "Onsite"}, headers=_employer(env)
    )
    ok = env.client.patch(
        _url(application_id),
        json={"mode": "Onsite", "location": "Tầng 5, 12 Lê Lợi"},
        headers=_employer(env),
    )

    assert missing.status_code == 400
    assert "location" in missing.json()
    assert ok.status_code == 200
    assert ok.json()["mode"] == "Onsite"


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"duration_minutes": None},
        {"scheduled_at": "2000-01-01T00:00:00Z"},
        {"location": " \t "},
    ],
    ids=["empty", "null-required", "past", "blank-location"],
)
def test_reschedule_invalid_body_returns_400(env, body):
    application_id = _application(env)
    _schedule(env, application_id)

    response = env.client.patch(_url(application_id), json=body, headers=_employer(env))

    assert response.status_code == 400


def test_schedule_strips_location(env):
    application_id = _application(env)

    response = _schedule(env, application_id, location="  Tầng 5, 12 Lê Lợi  ")

    assert response.status_code == 201
    assert response.json()["location"] == "Tầng 5, 12 Lê Lợi"


def test_reschedule_without_active_interview_returns_404(env):
    application_id = _application(env)

    response = env.client.patch(
        _url(application_id), json={"duration_minutes": 30}, headers=_employer(env)
    )

    assert response.status_code == 404


def test_reschedule_closed_application_returns_409(env):
    application_id = _application(env)
    _schedule(env, application_id)
    env.set_status(application_id, "Approved")

    response = env.client.patch(
        _url(application_id), json={"duration_minutes": 30}, headers=_employer(env)
    )

    assert response.status_code == 409


# ---------- Hủy ----------


def test_cancel_interview_keeps_application_status(env):
    application_id = _application(env)
    _schedule(env, application_id)
    env.sent_events()

    response = env.client.post(_url(application_id, "/cancel"), headers=_employer(env))

    assert response.status_code == 200
    assert response.json()["status"] == "Cancelled"
    detail = env.client.get(f"/api/applications/{application_id}", headers=_employer(env)).json()
    assert detail["status"] == "Interviewing"
    data = _single_event(env)["data"]
    assert data["action"] == "Cancelled"
    assert data["application_id"] == application_id
    assert data["recipient_id"] == str(CANDIDATE)
    assert data["recipient_email"] == env.clients.users[CANDIDATE].email
    assert data["mode"] == "Online"
    again = env.client.post(_url(application_id, "/cancel"), headers=_employer(env))
    assert again.status_code == 404


def test_candidate_cannot_cancel(env):
    application_id = _application(env)
    _schedule(env, application_id)

    response = env.client.post(_url(application_id, "/cancel"), headers=_candidate(env))

    assert response.status_code == 404


# ---------- Ứng viên trả lời ----------


@pytest.mark.parametrize(("accept", "expected"), [(True, "Confirmed"), (False, "Declined")])
def test_candidate_responds_and_employer_is_notified(env, accept, expected):
    application_id = _application(env)
    _schedule(env, application_id)
    env.sent_events()

    response = env.client.post(
        _url(application_id, "/response"),
        json={"accept": accept, "candidate_note": "Em cảm ơn."},
        headers=_candidate(env),
    )

    assert response.status_code == 200
    assert response.json()["status"] == expected
    assert response.json()["candidate_note"] == "Em cảm ơn."
    seen_by_employer = env.client.get(_url(application_id), headers=_employer(env)).json()
    assert seen_by_employer["status"] == expected
    event = _single_event(env)
    assert event["data"]["action"] == expected
    assert event["data"]["recipient_id"] == str(EMPLOYER)
    assert event["data"]["recipient_email"] == EMPLOYER_EMAIL
    assert event["data"]["candidate_note"] == "Em cảm ơn."
    assert event["data"]["application_id"] == application_id
    assert event["data"]["duration_minutes"] == 60


def test_cannot_respond_after_interview_time(env, monkeypatch):
    from app.routers import interviews

    application_id = _application(env)
    _schedule(env, application_id)
    env.sent_events()
    monkeypatch.setattr(interviews, "_now", lambda: datetime.now(UTC) + timedelta(days=10))

    response = env.client.post(
        _url(application_id, "/response"), json={"accept": True}, headers=_candidate(env)
    )

    assert response.status_code == 409
    assert env.sent_events() == []


def test_responding_twice_returns_409(env):
    application_id = _application(env)
    _schedule(env, application_id)
    url = _url(application_id, "/response")
    assert env.client.post(url, json={"accept": True}, headers=_candidate(env)).status_code == 200

    response = env.client.post(url, json={"accept": False}, headers=_candidate(env))

    assert response.status_code == 409


def test_employer_email_unavailable_still_responds(env):
    application_id = _application(env)
    _schedule(env, application_id)
    env.sent_events()
    env.clients.unavailable = "user"

    response = env.client.post(
        _url(application_id, "/response"), json={"accept": True}, headers=_candidate(env)
    )

    assert response.status_code == 200
    assert _single_event(env)["data"]["recipient_email"] is None


@pytest.mark.parametrize(
    "headers",
    [
        lambda env: env.headers(OTHER_CANDIDATE, "candidate"),
        lambda env: env.headers(EMPLOYER, "employer"),
    ],
    ids=["other-candidate", "employer"],
)
def test_only_candidate_of_application_can_respond(env, headers):
    application_id = _application(env)
    _schedule(env, application_id)

    response = env.client.post(
        _url(application_id, "/response"), json={"accept": True}, headers=headers(env)
    )

    assert response.status_code == 404


def test_respond_without_interview_returns_404(env):
    application_id = _application(env)

    response = env.client.post(
        _url(application_id, "/response"), json={"accept": True}, headers=_candidate(env)
    )

    assert response.status_code == 404
