import asyncio
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.clients import (
    DependencyUnavailable,
    ServiceClients,
    create_http_client,
    get_service_clients,
)
from app.config import settings
from app.main import app

JOB_ID = uuid.UUID("9a8b7c6d-2222-4e5f-8a9b-1c2d3e4f5a6b")


def _get_job(handler):
    async def run():
        async with create_http_client(httpx.MockTransport(handler)) as http_client:
            return await ServiceClients(http_client).get_job(JOB_ID)

    return asyncio.run(run())


def test_app_shares_one_http_client_and_closes_it_on_shutdown():
    class FakeRequest:
        pass

    request = FakeRequest()
    request.app = app
    with TestClient(app):
        shared = app.state.http_client
        assert get_service_clients(request)._http is shared
        assert get_service_clients(request)._http is shared
        assert not shared.is_closed
    assert shared.is_closed


def test_get_job_reads_snapshot_fields():
    def handler(request):
        assert request.url.path == f"/api/jobs/{JOB_ID}"
        return httpx.Response(
            200,
            json={
                "id": str(JOB_ID),
                "title": "Backend Developer",
                "work_model": "remote",
                "province": {"code": "01", "name": "Hà Nội"},
                "skills": [
                    {"id": 1, "name": "Python", "slug": "python"},
                    {"id": 2, "name": "Django", "slug": "django"},
                ],
            },
        )

    job = _get_job(handler)

    assert job.id == JOB_ID
    assert job.skills == {"python", "django"}
    assert job.province_code == "01"
    assert job.work_model == "remote"


def test_job_service_404_with_detail_means_no_job():
    assert _get_job(lambda r: httpx.Response(404, json={"detail": "Not found."})) is None


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(404, text="<html>Not Found</html>"),
        httpx.Response(500),
        httpx.Response(200, json={"title": "thiếu id"}),
        httpx.Response(200, text="khong phai json"),
    ],
    ids=["404-not-from-api", "500", "missing-id", "not-json"],
)
def test_bad_responses_become_503(response):
    with pytest.raises(DependencyUnavailable):
        _get_job(lambda r: response)


def test_connection_error_becomes_503():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(DependencyUnavailable):
        _get_job(handler)


def _call(handler, method, *args):
    async def run():
        async with create_http_client(httpx.MockTransport(handler)) as http_client:
            return await getattr(ServiceClients(http_client), method)(*args)

    return asyncio.run(run())


OPEN_JOB = {
    "id": str(JOB_ID),
    "employer_id": "33333333-3333-4333-8333-333333333333",
    "title": "Backend Developer",
    "salary_min": "15000000.00",
    "salary_max": None,
    "currency": "VND",
    "work_model": "hybrid",
    "employment_type": "FullTime",
    "status": "Open",
    "province": {"code": "79", "name": "Hồ Chí Minh"},
    "deadline": "2026-12-31",
    "company_name": "Công ty ABC",
    "company_logo_key": None,
    "skills": [{"id": 1, "name": "Python", "slug": "python"}],
    "created_at": "2026-12-10T08:00:00Z",
    "skill_ids": [1],
}


def test_list_open_jobs_sends_internal_token_and_parses_jobs(monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")

    def handler(request):
        assert request.url.path == "/api/jobs/internal/open-with-skills"
        assert request.url.params["limit"] == "200"
        assert request.headers["X-Internal-Token"] == "secret-token"
        return httpx.Response(200, json=[OPEN_JOB])

    [job] = _call(handler, "list_open_jobs")

    assert job.id == JOB_ID
    assert job.skill_ids == [1]
    assert job.salary_min == "15000000.00"
    assert job.province.name == "Hồ Chí Minh"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(403, json={"detail": "Forbidden"}),
        httpx.Response(500),
        httpx.Response(200, json={"results": []}),
        httpx.Response(200, json=[{**OPEN_JOB, "skill_ids": None}]),
        httpx.Response(200, text="khong phai json"),
    ],
    ids=["403-token", "500", "not-a-list", "bad-skill-ids", "not-json"],
)
def test_list_open_jobs_bad_responses_become_503(response):
    with pytest.raises(DependencyUnavailable):
        _call(lambda r: response, "list_open_jobs")


def test_list_open_jobs_connection_error_becomes_503():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(DependencyUnavailable):
        _call(handler, "list_open_jobs")


def test_candidate_skill_ids_sends_internal_token(monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")
    user_id = uuid.uuid4()

    def handler(request):
        assert request.url.path == f"/api/users/internal/{user_id}/skills"
        assert request.headers["X-Internal-Token"] == "secret-token"
        return httpx.Response(
            200,
            json=[
                {"skill_id": 1, "name": "Python", "slug": "python"},
                {"skill_id": 4, "name": None, "slug": None},
            ],
        )

    assert _call(handler, "get_candidate_skill_ids", user_id) == {1, 4}


def test_candidate_without_users_record_has_no_skills():
    response = httpx.Response(404, json={"detail": "Not found."})

    assert _call(lambda r: response, "get_candidate_skill_ids", uuid.uuid4()) == set()


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(404, text="<html>Not Found</html>"),
        httpx.Response(403, json={"detail": "Forbidden"}),
        httpx.Response(503),
        httpx.Response(200, json=[{"name": "thiếu skill_id"}]),
    ],
    ids=["404-not-from-api", "403-token", "503", "missing-skill-id"],
)
def test_candidate_skill_errors_return_none(response):
    assert _call(lambda r: response, "get_candidate_skill_ids", uuid.uuid4()) is None


def test_candidate_skill_connection_error_returns_none():
    def handler(request):
        raise httpx.ReadTimeout("timeout", request=request)

    assert _call(handler, "get_candidate_skill_ids", uuid.uuid4()) is None
