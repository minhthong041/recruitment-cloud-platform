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
