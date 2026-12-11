"""POST /api/recommendations/events: DynamoDB bằng moto, Job Service bằng lớp giả."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from boto3.dynamodb.conditions import Key
from fastapi.testclient import TestClient

from app.clients import DependencyUnavailable, JobSnapshot, get_service_clients
from app.dynamodb import get_events_table
from app.main import app
from app.routers import events as events_router
from tests.test_dynamodb import events_table  # noqa: F401  (fixture bảng moto)

CANDIDATE = uuid.UUID("11111111-1111-4111-8111-111111111111")
EMPLOYER = uuid.UUID("33333333-3333-4333-8333-333333333333")
URL = "/api/recommendations/events"


class FakeClients:
    def __init__(self):
        self.jobs: dict[uuid.UUID, JobSnapshot] = {}
        self.unavailable = False

    async def get_job(self, job_id):
        if self.unavailable:
            raise DependencyUnavailable("Job Service")
        return self.jobs.get(job_id)

    def add_job(self, skills=("python", "django"), province_code="79", work_model="hybrid"):
        job = JobSnapshot(uuid.uuid4(), frozenset(skills), province_code, work_model)
        self.jobs[job.id] = job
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


def _headers(sub=CANDIDATE, groups="candidate"):
    return {"x-user-sub": str(sub), "x-user-groups": groups}


def _post(client, body, **headers):
    return client.post(URL, json=body, headers=_headers(**headers))


def _items(table, sub=CANDIDATE):
    return table.query(KeyConditionExpression=Key("user_id").eq(str(sub)))["Items"]


def test_records_event_with_job_snapshot(env):
    client, clients, table = env
    job = clients.add_job()

    response = _post(client, {"job_id": str(job.id), "event_type": "CLICK", "source": "search"})

    assert response.status_code == 202
    body = response.json()
    assert body["recorded"] is True
    [item] = _items(table)
    assert item["event_id"] == body["event_id"]
    assert item["sk"].endswith(f"#{body['event_id']}")
    assert item["sk"][:24].endswith("Z")  # 2026-11-19T08:30:00.123Z
    assert item["event_type"] == "CLICK"
    assert item["job_id"] == str(job.id)
    assert item["skills"] == {"python", "django"}
    assert item["province_code"] == "79"
    assert item["work_model"] == "hybrid"
    assert item["source"] == "search"
    created = datetime.fromisoformat(item["created_at"].replace("Z", "+00:00"))
    assert int(item["expires_at"]) == int((created + timedelta(days=180)).timestamp())


def test_job_without_skills_or_source_omits_attributes(env):
    client, clients, table = env
    job = clients.add_job(skills=(), province_code=None, work_model=None)

    assert _post(client, {"job_id": str(job.id), "event_type": "APPLY"}).status_code == 202

    [item] = _items(table)
    for attribute in ("skills", "province_code", "work_model", "source"):
        assert attribute not in item


def test_view_within_five_minutes_is_not_recorded_again(env):
    client, clients, table = env
    job = clients.add_job()
    other_job = clients.add_job()
    body = {"job_id": str(job.id), "event_type": "VIEW", "source": "job_detail"}

    first = _post(client, body)
    second = _post(client, body)
    other = _post(client, {"job_id": str(other_job.id), "event_type": "VIEW"})
    click = _post(client, {"job_id": str(job.id), "event_type": "CLICK"})

    assert first.json()["recorded"] is True
    assert second.status_code == 202
    assert second.json() == {"recorded": False, "event_id": None}
    assert other.json()["recorded"] is True
    assert click.json()["recorded"] is True
    assert len(_items(table)) == 3


def test_view_older_than_five_minutes_is_recorded(env, monkeypatch):
    client, clients, table = env
    job = clients.add_job()
    body = {"job_id": str(job.id), "event_type": "VIEW"}
    assert _post(client, body).json()["recorded"] is True

    later = datetime.now(UTC) + timedelta(minutes=6)

    class LaterDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return later

    monkeypatch.setattr(events_router, "datetime", LaterDatetime)

    assert _post(client, body).json()["recorded"] is True
    assert len(_items(table)) == 2


def test_views_of_other_candidates_do_not_count(env):
    client, clients, table = env
    job = clients.add_job()
    body = {"job_id": str(job.id), "event_type": "VIEW"}
    other = uuid.UUID("22222222-2222-4222-8222-222222222222")

    assert _post(client, body, sub=other).json()["recorded"] is True
    assert _post(client, body).json()["recorded"] is True


def test_unknown_job_returns_404(env):
    client, _, table = env

    response = _post(client, {"job_id": str(uuid.uuid4()), "event_type": "VIEW"})

    assert response.status_code == 404
    assert response.json() == {"detail": "Không tìm thấy tin tuyển dụng."}
    assert _items(table) == []


def test_job_service_down_returns_503(env):
    client, clients, _ = env
    job = clients.add_job()
    clients.unavailable = True

    assert _post(client, {"job_id": str(job.id), "event_type": "VIEW"}).status_code == 503


def test_dynamodb_error_returns_503(env):
    client, clients, _ = env
    job = clients.add_job()

    class BrokenTable:
        def query(self, **kwargs):
            from botocore.exceptions import ClientError

            raise ClientError({"Error": {"Code": "ResourceNotFoundException"}}, "Query")

    app.dependency_overrides[get_events_table] = lambda: BrokenTable()

    assert _post(client, {"job_id": str(job.id), "event_type": "VIEW"}).status_code == 503


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"event_type": "VIEW"}, "job_id"),
        ({"job_id": "abc", "event_type": "VIEW"}, "job_id"),
        ({"job_id": str(uuid.uuid4()), "event_type": "LIKE"}, "event_type"),
        ({"job_id": str(uuid.uuid4()), "event_type": "VIEW", "source": "email"}, "source"),
    ],
)
def test_invalid_body_returns_400(env, body, field):
    client, _, _ = env

    response = _post(client, body)

    assert response.status_code == 400
    assert list(response.json()) == [field]


def test_requires_login(env):
    client, _, _ = env

    response = client.post(URL, json={"job_id": str(uuid.uuid4()), "event_type": "VIEW"})

    assert response.status_code == 401


@pytest.mark.parametrize("groups", ["employer", "none", ""])
def test_only_candidates(env, groups):
    client, clients, _ = env
    job = clients.add_job()

    response = _post(client, {"job_id": str(job.id), "event_type": "VIEW"}, groups=groups)

    assert response.status_code == 403
