"""Test API hồ sơ ứng tuyển.

Database: mặc định SQLite trong bộ nhớ (aiosqlite) để CI không cần PostgreSQL.
Muốn chạy trên PostgreSQL thật (enum, timestamptz, FOR UPDATE), đặt biến API_TEST_DATABASE_URL tới
một database trống có tên kết thúc bằng `_test`, ví dụ
postgresql+asyncpg://postgres:postgres@localhost:5433/application_api_test.
Mỗi test tạo bảng rồi xóa bảng. Job/User Service: FakeClients. S3, SQS: moto.
"""

import json
import os
import uuid
from datetime import date, timedelta
from pathlib import Path

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker
from moto import mock_aws
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool, StaticPool

from app.clients import DependencyUnavailable, JobInfo, UserInfo, get_service_clients
from app.config import settings
from app.db import Base, get_session
from app.events import EventPublisher, get_event_publisher, make_sqs_client
from app.main import app
from app.models import ApplicationStatus
from app.routers.applications import _today_vietnam
from app.storage import get_s3_client, make_s3_client
from tests.constants import TEST_REGION

TEST_DB_URL = os.environ.get("API_TEST_DATABASE_URL")
EVENTS_DIR = Path(__file__).resolve().parents[3] / "docs" / "events"
CV_BUCKET = "recruitment-cv-test"
CANDIDATE = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER_CANDIDATE = uuid.UUID("22222222-2222-4222-8222-222222222222")
EMPLOYER = uuid.UUID("33333333-3333-4333-8333-333333333333")
OTHER_EMPLOYER = uuid.UUID("44444444-4444-4444-8444-444444444444")


class FakeClients:
    def __init__(self):
        self.jobs: dict[uuid.UUID, JobInfo] = {}
        self.users: dict[uuid.UUID, UserInfo] = {}
        self.unavailable: str | None = None

    async def get_job(self, job_id):
        if self.unavailable == "job":
            raise DependencyUnavailable("Job Service")
        return self.jobs.get(job_id)

    async def get_user(self, user_id):
        if self.unavailable == "user":
            raise DependencyUnavailable("User Service")
        return self.users.get(user_id)

    def add_job(self, employer=EMPLOYER, status="Open", deadline=None, title="Backend Developer"):
        job = JobInfo(uuid.uuid4(), title, employer, status, deadline)
        self.jobs[job.id] = job
        return job


class Env:
    def __init__(self, client, clients, s3, sqs, queue_url):
        self.client = client
        self.clients = clients
        self.s3 = s3
        self.sqs = sqs
        self.queue_url = queue_url

    def sent_events(self):
        """Lấy (và xóa khỏi hàng đợi) các sự kiện đã gửi; hàng đợi Standard không bảo đảm thứ tự."""
        messages = []
        while True:
            batch = self.sqs.receive_message(
                QueueUrl=self.queue_url, MaxNumberOfMessages=10, WaitTimeSeconds=0
            ).get("Messages", [])
            if not batch:
                break
            for message in batch:
                messages.append(json.loads(message["Body"]))
                self.sqs.delete_message(
                    QueueUrl=self.queue_url, ReceiptHandle=message["ReceiptHandle"]
                )
        return messages

    def headers(self, sub, groups):
        return {"x-user-sub": str(sub), "x-user-groups": groups}

    def upload_cv(self, sub=CANDIDATE):
        key = f"cv/{sub}/{uuid.uuid4()}.pdf"
        self.s3.put_object(Bucket=CV_BUCKET, Key=key, Body=b"%PDF-1.4")
        return key

    def apply(self, job, sub=CANDIDATE, cv_key=None, **extra):
        body = {"job_id": str(job.id), "cv_key": cv_key or self.upload_cv(sub), **extra}
        return self.client.post(
            "/api/applications", json=body, headers=self.headers(sub, "candidate")
        )

    def set_status(self, application_id, status, sub=EMPLOYER, note=None):
        return self.client.patch(
            f"/api/applications/{application_id}/status",
            json={"status": status, "note": note},
            headers=self.headers(sub, "employer"),
        )


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr(settings, "cv_bucket_name", CV_BUCKET)
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")

    if TEST_DB_URL:
        assert make_url(TEST_DB_URL).database.endswith("_test"), "Chỉ chạy trên database *_test"
        engine = create_async_engine(TEST_DB_URL, poolclass=NullPool)
    else:
        engine = create_async_engine(
            "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
        )
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def session_override():
        async with sessions() as session:
            yield session

    async def create_tables():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)

    async def drop_tables():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
        await engine.dispose()

    clients = FakeClients()
    for sub, name in [(CANDIDATE, "Nguyễn Văn An"), (OTHER_CANDIDATE, "Trần Thị Bình")]:
        clients.users[sub] = UserInfo(sub, f"{sub.hex[:6]}@example.com", name)

    with mock_aws():
        s3 = make_s3_client()
        boto3.client("s3", region_name=TEST_REGION).create_bucket(
            Bucket=CV_BUCKET,
            CreateBucketConfiguration={"LocationConstraint": TEST_REGION},
        )
        app.dependency_overrides[get_session] = session_override
        app.dependency_overrides[get_service_clients] = lambda: clients
        app.dependency_overrides[get_s3_client] = lambda: s3
        sqs = make_sqs_client()
        queue_url = sqs.create_queue(QueueName="application-events-test")["QueueUrl"]
        monkeypatch.setattr(settings, "sqs_queue_url", queue_url)
        app.dependency_overrides[get_event_publisher] = lambda: EventPublisher(sqs)
        try:
            # Dùng context manager để mọi request chạy trên cùng một event loop với engine.
            with TestClient(app) as client:
                client.portal.call(create_tables)
                yield Env(client, clients, s3, sqs, queue_url)
                client.portal.call(drop_tables)
        finally:
            app.dependency_overrides.clear()


# ---------- POST /api/applications ----------


def test_candidate_applies_successfully(env):
    job = env.clients.add_job()
    cv_key = env.upload_cv()

    response = env.apply(job, cv_key=cv_key, cover_letter="Em rất quan tâm.")

    assert response.status_code == 201
    body = response.json()
    assert body["job_id"] == str(job.id)
    assert body["job_title"] == "Backend Developer"
    assert body["employer_id"] == str(EMPLOYER)
    assert body["candidate_id"] == str(CANDIDATE)
    assert body["candidate_name"] == "Nguyễn Văn An"
    assert body["candidate_email"] == env.clients.users[CANDIDATE].email
    assert body["cv_key"] == cv_key
    assert body["cover_letter"] == "Em rất quan tâm."
    assert body["status"] == "Pending"
    assert body["updated_at"] is None

    detail = env.client.get(
        f"/api/applications/{body['id']}", headers=env.headers(CANDIDATE, "candidate")
    ).json()
    assert len(detail["history"]) == 1
    assert detail["history"][0]["old_status"] is None
    assert detail["history"][0]["new_status"] == "Pending"
    assert detail["history"][0]["changed_by"] == str(CANDIDATE)


def test_applying_twice_returns_409(env):
    job = env.clients.add_job()
    assert env.apply(job).status_code == 201

    response = env.apply(job)

    assert response.status_code == 409
    assert response.json() == {"detail": "Bạn đã nộp hồ sơ vào tin này."}


def test_cannot_reapply_after_rejected(env):
    job = env.clients.add_job()
    application_id = env.apply(job).json()["id"]
    assert env.set_status(application_id, "Rejected").status_code == 200

    assert env.apply(job).status_code == 409


def test_deadline_today_is_still_open(env):
    job = env.clients.add_job(deadline=_today_vietnam())

    assert env.apply(job).status_code == 201


@pytest.mark.parametrize(
    "job_kwargs",
    [{"status": "Closed"}, {"status": "Draft"}, {"deadline": date.today() - timedelta(days=2)}],
    ids=["closed", "draft", "past-deadline"],
)
def test_job_not_accepting_returns_400(env, job_kwargs):
    job = env.clients.add_job(**job_kwargs)

    response = env.apply(job)

    assert response.status_code == 400
    assert response.json() == {"detail": "Tin tuyển dụng không còn nhận hồ sơ."}


def test_unknown_job_returns_404(env):
    job = JobInfo(uuid.uuid4(), "x", EMPLOYER, "Open", None)  # không có trong Job Service

    assert env.apply(job).status_code == 404


def test_cv_of_another_user_returns_400(env):
    job = env.clients.add_job()
    other_cv = env.upload_cv(OTHER_CANDIDATE)

    response = env.apply(job, cv_key=other_cv)

    assert response.status_code == 400
    assert "detail" in response.json()


def test_cv_not_uploaded_returns_400(env):
    job = env.clients.add_job()

    response = env.apply(job, cv_key=f"cv/{CANDIDATE}/{uuid.uuid4()}.pdf")

    assert response.status_code == 400
    assert response.json() == {"detail": "Không tìm thấy file CV, hãy upload lại."}


def test_cv_check_forbidden_returns_503(env):
    """Task role thiếu quyền: S3 trả 403 cho HeadObject, không được thành lỗi 500."""

    class ForbiddenS3:
        def head_object(self, **kwargs):
            raise ClientError({"Error": {"Code": "403", "Message": "Forbidden"}}, "HeadObject")

    job = env.clients.add_job()
    cv_key = env.upload_cv()
    app.dependency_overrides[get_s3_client] = ForbiddenS3

    response = env.apply(job, cv_key=cv_key)

    assert response.status_code == 503
    assert "detail" in response.json()


def test_candidate_without_profile_returns_400(env):
    job = env.clients.add_job()
    env.clients.users[CANDIDATE] = UserInfo(CANDIDATE, "a@example.com", None)

    response = env.apply(job)

    assert response.status_code == 400
    assert response.json() == {"detail": "Bạn cần tạo hồ sơ ứng viên trước khi nộp."}


@pytest.mark.parametrize("service", ["job", "user"])
def test_dependency_down_returns_503_and_saves_nothing(env, service):
    job = env.clients.add_job()
    env.clients.unavailable = service

    response = env.apply(job)

    assert response.status_code == 503
    env.clients.unavailable = None
    mine = env.client.get("/api/applications/mine", headers=env.headers(CANDIDATE, "candidate"))
    assert mine.json()["count"] == 0


def test_employer_cannot_apply(env):
    job = env.clients.add_job()
    response = env.client.post(
        "/api/applications",
        json={"job_id": str(job.id), "cv_key": env.upload_cv(EMPLOYER)},
        headers=env.headers(EMPLOYER, "employer"),
    )

    assert response.status_code == 403


def test_invalid_body_returns_400_field_errors(env):
    response = env.client.post(
        "/api/applications",
        json={"job_id": "not-a-uuid"},
        headers=env.headers(CANDIDATE, "candidate"),
    )

    assert response.status_code == 400
    assert set(response.json()) == {"job_id", "cv_key"}


# ---------- GET /mine, /received ----------


def test_mine_lists_only_own_applications_newest_first(env):
    jobs = [env.clients.add_job(title=f"Job {i}") for i in range(3)]
    for job in jobs:
        assert env.apply(job).status_code == 201
    assert env.apply(jobs[0], sub=OTHER_CANDIDATE).status_code == 201

    response = env.client.get(
        "/api/applications/mine?page_size=2", headers=env.headers(CANDIDATE, "candidate")
    )

    body = response.json()
    assert response.status_code == 200
    assert body["count"] == 3
    assert [item["job_title"] for item in body["results"]] == ["Job 2", "Job 1"]
    assert body["previous"] is None
    # Link tương đối (không lộ host nội bộ của ALB), giữ nguyên các tham số khác.
    assert body["next"].startswith("/api/applications/mine?")
    assert "page=2" in body["next"]
    assert "page_size=2" in body["next"]

    second = env.client.get(body["next"], headers=env.headers(CANDIDATE, "candidate")).json()
    assert [item["job_title"] for item in second["results"]] == ["Job 0"]
    assert second["next"] is None
    assert "page=1" in second["previous"]


def test_mine_filters_by_job_and_status(env):
    first, second = env.clients.add_job(), env.clients.add_job()
    first_id = env.apply(first).json()["id"]
    env.apply(second)
    env.set_status(first_id, "Approved")
    headers = env.headers(CANDIDATE, "candidate")

    by_job = env.client.get(f"/api/applications/mine?job_id={second.id}", headers=headers).json()
    by_status = env.client.get("/api/applications/mine?status=Approved", headers=headers).json()

    assert by_job["count"] == 1
    assert by_job["results"][0]["job_id"] == str(second.id)
    assert by_status["count"] == 1
    assert by_status["results"][0]["id"] == first_id


def test_received_lists_only_employer_jobs(env):
    mine = env.clients.add_job(employer=EMPLOYER)
    others = env.clients.add_job(employer=OTHER_EMPLOYER)
    env.apply(mine)
    env.apply(mine, sub=OTHER_CANDIDATE)
    env.apply(others)

    response = env.client.get(
        "/api/applications/received", headers=env.headers(EMPLOYER, "employer")
    )
    filtered = env.client.get(
        f"/api/applications/received?job_id={others.id}", headers=env.headers(EMPLOYER, "employer")
    )

    assert response.status_code == 200
    assert response.json()["count"] == 2
    assert {item["employer_id"] for item in response.json()["results"]} == {str(EMPLOYER)}
    assert filtered.json()["count"] == 0


@pytest.mark.parametrize(
    ("path", "groups"),
    [("/api/applications/received", "candidate"), ("/api/applications/mine", "employer")],
)
def test_list_requires_right_role(env, path, groups):
    assert env.client.get(path, headers=env.headers(CANDIDATE, groups)).status_code == 403


@pytest.mark.parametrize("query", ["page=0", "page_size=51", "status=Unknown"])
def test_invalid_list_query_returns_400(env, query):
    response = env.client.get(
        f"/api/applications/mine?{query}", headers=env.headers(CANDIDATE, "candidate")
    )

    assert response.status_code == 400


# ---------- GET /{id} ----------


def test_detail_visible_to_candidate_and_employer_only(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]
    url = f"/api/applications/{application_id}"

    assert env.client.get(url, headers=env.headers(CANDIDATE, "candidate")).status_code == 200
    assert env.client.get(url, headers=env.headers(EMPLOYER, "employer")).status_code == 200
    stranger = env.client.get(url, headers=env.headers(OTHER_EMPLOYER, "employer"))
    assert stranger.status_code == 404
    assert stranger.json() == {"detail": "Không tìm thấy hồ sơ."}


def test_invalid_application_id_returns_400_with_id_field(env):
    response = env.client.get(
        "/api/applications/not-a-uuid", headers=env.headers(CANDIDATE, "candidate")
    )

    assert response.status_code == 400
    assert list(response.json()) == ["id"]


def test_unknown_application_returns_404(env):
    response = env.client.get(
        f"/api/applications/{uuid.uuid4()}", headers=env.headers(CANDIDATE, "candidate")
    )

    assert response.status_code == 404


# ---------- PATCH /{id}/status ----------


def test_employer_moves_application_through_statuses(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]

    reviewed = env.set_status(application_id, "Reviewed")
    interviewing = env.set_status(application_id, "Interviewing", note="Phỏng vấn 9h thứ Hai.")
    approved = env.set_status(application_id, "Approved")

    assert [r.status_code for r in (reviewed, interviewing, approved)] == [200, 200, 200]
    body = approved.json()
    assert body["status"] == "Approved"
    assert body["updated_at"] is not None
    history = body["history"]
    assert [(h["old_status"], h["new_status"]) for h in history] == [
        (None, "Pending"),
        ("Pending", "Reviewed"),
        ("Reviewed", "Interviewing"),
        ("Interviewing", "Approved"),
    ]
    assert history[2]["note"] == "Phỏng vấn 9h thứ Hai."
    assert history[3]["changed_by"] == str(EMPLOYER)


@pytest.mark.parametrize(
    ("steps", "target"),
    [(["Approved"], "Rejected"), (["Rejected"], "Approved"), (["Interviewing"], "Reviewed")],
)
def test_invalid_transition_returns_409(env, steps, target):
    application_id = env.apply(env.clients.add_job()).json()["id"]
    for step in steps:
        assert env.set_status(application_id, step).status_code == 200

    response = env.set_status(application_id, target)

    assert response.status_code == 409
    assert "detail" in response.json()


def test_back_to_pending_is_invalid_input(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]

    response = env.set_status(application_id, "Pending")

    assert response.status_code == 400
    assert list(response.json()) == ["status"]


@pytest.mark.parametrize("sub", [CANDIDATE, OTHER_EMPLOYER])
def test_only_job_owner_changes_status(env, sub):
    application_id = env.apply(env.clients.add_job()).json()["id"]

    response = env.set_status(application_id, "Approved", sub=sub)

    assert response.status_code == 404


# ---------- GET /{id}/cv ----------


def test_cv_download_url_for_owner_and_employer(env):
    cv_key = env.upload_cv()
    application_id = env.apply(env.clients.add_job(), cv_key=cv_key).json()["id"]
    url = f"/api/applications/{application_id}/cv"

    for sub, groups in [(CANDIDATE, "candidate"), (EMPLOYER, "employer")]:
        response = env.client.get(url, headers=env.headers(sub, groups))
        assert response.status_code == 200
        body = response.json()
        assert body["expires_in"] == 300
        assert CV_BUCKET in body["url"]
        assert cv_key in body["url"]
        assert "X-Amz-Expires=300" in body["url"]

    assert env.client.get(url, headers=env.headers(OTHER_CANDIDATE, "candidate")).status_code == 404


# ---------- Sự kiện SQS (docs/events/) ----------


def _validate_event(message):
    schema_file = {
        "ApplicationSubmitted": "application-submitted.schema.json",
        "ApplicationStatusChanged": "application-status-changed.schema.json",
        "InterviewChanged": "interview-changed.schema.json",
    }[message["event_type"]]
    schema = json.loads((EVENTS_DIR / schema_file).read_text(encoding="utf-8"))
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(message)


def test_apply_sends_application_submitted_to_employer(env):
    env.clients.users[EMPLOYER] = UserInfo(EMPLOYER, "tuyen.dung@example.com", "Công ty ABC")
    job = env.clients.add_job()

    body = env.apply(job).json()

    [message] = env.sent_events()
    _validate_event(message)
    assert message["event_type"] == "ApplicationSubmitted"
    assert message["occurred_at"].endswith("Z")
    assert message["occurred_at"][:19] == body["applied_at"][:19]
    assert message["data"] == {
        "application_id": body["id"],
        "job_id": str(job.id),
        "job_title": "Backend Developer",
        "candidate_id": str(CANDIDATE),
        "candidate_name": "Nguyễn Văn An",
        "employer_id": str(EMPLOYER),
        "old_status": None,
        "new_status": "Pending",
        "recipient_id": str(EMPLOYER),
        "recipient_email": "tuyen.dung@example.com",
    }


def test_apply_event_without_employer_record_has_null_email(env):
    env.apply(env.clients.add_job())

    [message] = env.sent_events()
    _validate_event(message)
    assert message["data"]["recipient_email"] is None


def test_apply_still_succeeds_when_employer_lookup_fails(env):
    clients = env.clients
    original_get_user = clients.get_user

    async def get_user(user_id):
        if user_id == EMPLOYER:
            raise DependencyUnavailable("User Service")
        return await original_get_user(user_id)

    clients.get_user = get_user

    response = env.apply(clients.add_job())

    assert response.status_code == 201
    [message] = env.sent_events()
    assert message["data"]["recipient_email"] is None


def test_status_change_sends_event_to_candidate(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]
    env.sent_events()

    response = env.set_status(application_id, "Approved", note="Mời bạn phỏng vấn.")

    [message] = env.sent_events()
    _validate_event(message)
    assert message["event_type"] == "ApplicationStatusChanged"
    assert message["occurred_at"][:19] == response.json()["history"][-1]["changed_at"][:19]
    data = message["data"]
    assert (data["old_status"], data["new_status"]) == ("Pending", "Approved")
    assert data["note"] == "Mời bạn phỏng vấn."
    assert data["recipient_id"] == str(CANDIDATE)
    assert data["recipient_email"] == env.clients.users[CANDIDATE].email
    assert data["employer_id"] == str(EMPLOYER)


def test_every_event_has_unique_event_id(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]
    env.set_status(application_id, "Reviewed")
    env.set_status(application_id, "Rejected")

    messages = env.sent_events()

    assert len(messages) == 3
    assert len({m["event_id"] for m in messages}) == 3
    for message in messages:
        _validate_event(message)


def test_failed_rejected_status_change_sends_nothing(env):
    application_id = env.apply(env.clients.add_job()).json()["id"]
    env.set_status(application_id, "Approved")
    env.sent_events()

    assert env.set_status(application_id, "Rejected").status_code == 409
    assert env.sent_events() == []


def test_sqs_failure_keeps_data_and_returns_success(env, monkeypatch, caplog):
    monkeypatch.setattr(settings, "sqs_queue_url", env.queue_url + "-khong-ton-tai")
    job = env.clients.add_job()

    created = env.apply(job)
    changed = env.set_status(created.json()["id"], "Reviewed")

    assert created.status_code == 201
    assert changed.status_code == 200
    assert changed.json()["status"] == "Reviewed"
    assert "lên SQS lỗi" in caplog.text


def test_without_queue_url_nothing_is_sent_and_employer_not_looked_up(env, monkeypatch):
    monkeypatch.setattr(settings, "sqs_queue_url", "")
    looked_up = []
    original_get_user = env.clients.get_user

    async def get_user(user_id):
        looked_up.append(user_id)
        return await original_get_user(user_id)

    env.clients.get_user = get_user

    application_id = env.apply(env.clients.add_job()).json()["id"]
    assert env.set_status(application_id, "Reviewed").status_code == 200

    assert looked_up == [CANDIDATE]
    assert env.sent_events() == []


# ---------- GET /api/applications/internal/employers/{e}/candidates/{c} ----------

INTERNAL_TOKEN = "test-internal-token"


def _access(env, employer, candidate, token=INTERNAL_TOKEN):
    headers = {"x-internal-token": token} if token is not None else {}
    return env.client.get(
        f"/api/applications/internal/employers/{employer}/candidates/{candidate}", headers=headers
    )


def test_internal_access_true_only_for_own_jobs(env, monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", INTERNAL_TOKEN)
    assert env.apply(env.clients.add_job()).status_code == 201

    assert _access(env, EMPLOYER, CANDIDATE).json() == {"has_applied": True}
    assert _access(env, OTHER_EMPLOYER, CANDIDATE).json() == {"has_applied": False}
    assert _access(env, EMPLOYER, OTHER_CANDIDATE).json() == {"has_applied": False}


def test_internal_access_counts_rejected_application(env, monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", INTERNAL_TOKEN)
    application_id = env.apply(env.clients.add_job()).json()["id"]
    assert env.set_status(application_id, "Rejected").status_code == 200

    assert _access(env, EMPLOYER, CANDIDATE).json() == {"has_applied": True}


@pytest.mark.parametrize("token", [None, "", "sai-token"])
def test_internal_access_requires_token(env, monkeypatch, token):
    monkeypatch.setattr(settings, "internal_api_token", INTERNAL_TOKEN)
    assert _access(env, EMPLOYER, CANDIDATE, token=token).status_code == 403


def test_internal_access_closed_when_token_not_configured(env, monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", "")
    assert _access(env, EMPLOYER, CANDIDATE, token="").status_code == 403


def test_admin_stats_counts_by_status(env):
    jobs = [env.clients.add_job(title=f"Job {i}") for i in range(3)]
    ids = [env.apply(job).json()["id"] for job in jobs]
    assert env.apply(jobs[0], sub=OTHER_CANDIDATE).status_code == 201
    assert env.set_status(ids[0], "Reviewed").status_code == 200
    assert env.set_status(ids[1], "Rejected").status_code == 200

    response = env.client.get(
        "/api/applications/stats", headers=env.headers(OTHER_EMPLOYER, "admin")
    )

    assert response.status_code == 200
    assert response.json() == {
        "total": 4,
        "by_status": {
            "Pending": 2,
            "Reviewed": 1,
            "Interviewing": 0,
            "Approved": 0,
            "Rejected": 1,
        },
    }


def test_admin_stats_without_applications_returns_zeros(env):
    response = env.client.get(
        "/api/applications/stats", headers=env.headers(OTHER_EMPLOYER, "admin")
    )
    assert response.json()["total"] == 0
    assert set(response.json()["by_status"]) == {s.value for s in ApplicationStatus}


@pytest.mark.parametrize("groups", ["candidate", "employer", "none"])
def test_admin_stats_requires_admin(env, groups):
    path = "/api/applications/stats"
    assert env.client.get(path, headers=env.headers(CANDIDATE, groups)).status_code == 403
    assert env.client.get(path).status_code == 401
