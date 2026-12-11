"""GET /api/recommendations: DynamoDB bằng moto, Job/User Service bằng lớp giả."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

from app.clients import DependencyUnavailable, get_service_clients
from app.dynamodb import get_events_table
from app.main import app
from tests.test_dynamodb import events_table  # noqa: F401  (fixture bảng moto)
from tests.test_recommender import make_job

CANDIDATE = uuid.UUID("11111111-1111-4111-8111-111111111111")
URL = "/api/recommendations"


class FakeClients:
    def __init__(self):
        self.jobs = []  # mới nhất trước, như Job Service trả
        self.jobs_unavailable = False
        self.skill_ids: set[int] | None = set()
        self.skill_calls = 0

    async def list_open_jobs(self, limit=200):
        if self.jobs_unavailable:
            raise DependencyUnavailable("Job Service")
        return list(self.jobs)

    async def get_candidate_skill_ids(self, user_id):
        assert user_id == CANDIDATE
        self.skill_calls += 1
        return self.skill_ids

    def add_job(self, *args, **kwargs):
        job = make_job(*args, **kwargs)
        self.jobs.append(job)
        return job


@pytest.fixture
def env(events_table):  # noqa: F811
    clients = FakeClients()
    app.dependency_overrides[get_service_clients] = lambda: clients
    app.dependency_overrides[get_events_table] = lambda: events_table
    try:
        with TestClient(app) as client:
            yield client, clients, events_table
    finally:
        app.dependency_overrides.clear()


def _get(client, sub=CANDIDATE, groups="candidate", **params):
    return client.get(URL, params=params, headers={"x-user-sub": str(sub), "x-user-groups": groups})


def _put_event(table, job, event_type, minutes_ago=0, sub=CANDIDATE):
    moment = datetime.now(UTC) - timedelta(minutes=minutes_ago)
    created = moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    event_id = str(uuid.uuid4())
    item = {
        "user_id": str(sub),
        "sk": f"{created}#{event_id}",
        "event_id": event_id,
        "event_type": event_type,
        "job_id": str(job.id),
        "created_at": created,
        "expires_at": int((moment + timedelta(days=180)).timestamp()),
        "province_code": job.province.code,
        "work_model": job.work_model,
    }
    if job.skills:
        item["skills"] = {skill.slug for skill in job.skills}
    table.put_item(Item=item)


def _ids(response):
    return [item["job"]["id"] for item in response.json()["items"]]


def test_history_strategy_ranks_by_behaviour_and_skips_applied_jobs(env):
    client, clients, table = env
    applied = clients.add_job(skills=("python", "django"))
    weak = clients.add_job(skills=("python", "java", "sql"), province=("01", "Hà Nội"))
    unrelated = clients.add_job(skills=("react",), province=("48", "Đà Nẵng"), work_model="onsite")
    strong = clients.add_job(skills=("python", "django"))
    _put_event(table, applied, "APPLY")
    _put_event(table, applied, "VIEW", minutes_ago=10)

    response = _get(client)

    assert response.status_code == 200
    body = response.json()
    assert body["strategy"] == "history"
    assert _ids(response) == [str(strong.id), str(weak.id)]
    assert str(applied.id) not in _ids(response) and str(unrelated.id) not in _ids(response)
    first = body["items"][0]
    assert first["score"] == 10.0
    assert first["reasons"][0] == "Khớp kỹ năng bạn quan tâm: Python, Django"
    assert set(first["job"]) == {
        "id", "title", "company_name", "company_logo_key", "province", "work_model",
        "employment_type", "salary_min", "salary_max", "currency", "deadline", "skills",
    }  # fmt: skip
    assert clients.skill_calls == 0  # có hành vi khớp thì không gọi User Service


def test_profile_strategy_when_no_behaviour(env):
    client, clients, _ = env
    clients.add_job(skills=("java",))
    partial = clients.add_job(skills=("python", "react"))
    exact = clients.add_job(skills=("python", "django"))
    clients.skill_ids = {1, 2}

    response = _get(client)

    body = response.json()
    assert body["strategy"] == "profile"
    assert _ids(response) == [str(exact.id), str(partial.id)]
    assert body["items"][0]["score"] == 10.0
    assert body["items"][0]["reasons"] == ["Khớp kỹ năng trong hồ sơ: Django, Python"]


def test_profile_strategy_when_behaviour_matches_no_open_job(env):
    client, clients, table = env
    closed = make_job(skills=("react",), province=("48", "Đà Nẵng"), work_model="onsite")
    _put_event(table, closed, "CLICK")
    match = clients.add_job(skills=("python",))
    clients.skill_ids = {1}

    response = _get(client)

    assert response.json()["strategy"] == "profile"
    assert _ids(response) == [str(match.id)]


def test_latest_strategy_for_candidate_without_data(env):
    client, clients, _ = env
    jobs = [clients.add_job() for _ in range(3)]

    response = _get(client, limit=2)

    assert response.json() == {
        "strategy": "latest",
        "items": [
            {"job": response.json()["items"][i]["job"], "score": 0.0, "reasons": ["Tin mới đăng"]}
            for i in range(2)
        ],
    }
    assert _ids(response) == [str(jobs[0].id), str(jobs[1].id)]


def test_latest_strategy_when_user_service_fails(env):
    client, clients, _ = env
    job = clients.add_job(skills=("python",))
    clients.skill_ids = None  # User Service lỗi

    response = _get(client)

    assert response.status_code == 200
    assert response.json()["strategy"] == "latest"
    assert _ids(response) == [str(job.id)]


def test_latest_skips_applied_jobs_even_without_history_match(env):
    client, clients, table = env
    applied = clients.add_job(skills=(), province=("48", "Đà Nẵng"), work_model="onsite")
    other = clients.add_job(skills=(), province=("01", "Hà Nội"), work_model="remote")
    _put_event(table, applied, "APPLY")

    response = _get(client)

    assert response.json()["strategy"] == "latest"
    assert _ids(response) == [str(other.id)]


def test_applied_job_outside_recent_history_is_still_skipped(env, monkeypatch):
    client, clients, table = env
    from app.routers import recommendations

    applied = clients.add_job(skills=("python",))
    fresh = clients.add_job(skills=("python",))
    _put_event(table, applied, "APPLY", minutes_ago=60)
    for _ in range(3):
        _put_event(table, fresh, "VIEW")
    monkeypatch.setattr(recommendations, "HISTORY_SIZE", 2)

    assert _ids(_get(client)) == [str(fresh.id)]


def test_no_open_jobs_returns_empty_latest(env):
    client, _, _ = env

    assert _get(client).json() == {"strategy": "latest", "items": []}


def test_other_candidates_behaviour_is_ignored(env):
    client, clients, table = env
    job = clients.add_job()
    _put_event(table, job, "APPLY", sub=uuid.UUID("22222222-2222-4222-8222-222222222222"))

    response = _get(client)

    assert response.json()["strategy"] == "latest"
    assert _ids(response) == [str(job.id)]


def test_job_service_unavailable_returns_503(env):
    client, clients, _ = env
    clients.jobs_unavailable = True

    response = _get(client)

    assert response.status_code == 503
    assert response.json() == {"detail": "Job Service tạm thời không trả lời, thử lại sau."}


def test_dynamodb_error_returns_503(env, monkeypatch):
    client, clients, table = env
    clients.add_job()

    def broken_query(**kwargs):
        raise ClientError({"Error": {"Code": "InternalServerError", "Message": "x"}}, "Query")

    monkeypatch.setattr(table, "query", broken_query)

    response = _get(client)

    assert response.status_code == 503
    assert response.json() == {"detail": "Không đọc được lịch sử hành vi, thử lại sau."}


@pytest.mark.parametrize("limit", ["0", "21", "abc"])
def test_invalid_limit_returns_400(env, limit):
    client, _, _ = env

    response = _get(client, limit=limit)

    assert response.status_code == 400
    assert "limit" in response.json()


def test_employer_is_forbidden(env):
    client, _, _ = env

    response = _get(client, groups="employer")

    assert response.status_code == 403
    assert response.json() == {"detail": "Chức năng này chỉ dành cho ứng viên."}


def test_missing_identity_returns_401(env):
    client, _, _ = env

    assert client.get(URL).status_code == 401
