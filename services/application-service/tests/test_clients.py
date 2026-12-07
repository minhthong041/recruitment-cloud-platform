import asyncio
import uuid
from datetime import date

import httpx
import pytest

from app.clients import DependencyUnavailable, ServiceClients
from app.config import settings

JOB_ID = uuid.UUID("5f0c6a52-0000-4000-8000-000000000001")
USER_ID = uuid.UUID("2f0c6a1e-4b7d-4e55-9c1a-8d5b7a1e2c3f")


def _clients(handler):
    return ServiceClients(transport=httpx.MockTransport(handler))


def _run(coro):
    return asyncio.run(coro)


def test_get_job_reads_fields(monkeypatch):
    monkeypatch.setattr(settings, "job_service_url", "http://job-service:8000/")
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        return httpx.Response(
            200,
            json={
                "id": str(JOB_ID),
                "employer_id": str(USER_ID),
                "title": "Backend Developer",
                "status": "Open",
                "deadline": "2026-12-31",
                "company_name": "ACME",
            },
        )

    job = _run(_clients(handler).get_job(JOB_ID))

    assert seen["url"] == f"http://job-service:8000/api/jobs/{JOB_ID}"
    assert job.title == "Backend Developer"
    assert job.employer_id == USER_ID
    assert job.status == "Open"
    assert job.deadline == date(2026, 12, 31)


def test_get_job_without_deadline():
    def handler(request):
        return httpx.Response(
            200,
            json={"id": str(JOB_ID), "employer_id": str(USER_ID), "title": "x", "status": "Open"},
        )

    assert _run(_clients(handler).get_job(JOB_ID)).deadline is None


def test_get_job_404_returns_none():
    assert _run(_clients(lambda r: httpx.Response(404)).get_job(JOB_ID)) is None


@pytest.mark.parametrize(
    "handler",
    [
        lambda r: httpx.Response(502),
        lambda r: (_ for _ in ()).throw(httpx.ConnectError("refused")),
        lambda r: (_ for _ in ()).throw(httpx.ReadTimeout("slow")),
    ],
)
def test_job_service_failure_raises_503(handler):
    with pytest.raises(DependencyUnavailable) as exc:
        _run(_clients(handler).get_job(JOB_ID))

    assert exc.value.status_code == 503


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="<html>not json</html>"),
        httpx.Response(200, json={"id": str(JOB_ID), "title": "x"}),
        httpx.Response(
            200,
            json={
                "id": str(JOB_ID),
                "employer_id": str(USER_ID),
                "title": "x",
                "status": "Open",
                "deadline": "31/12/2026",
            },
        ),
    ],
    ids=["not-json", "missing-field", "bad-deadline"],
)
def test_job_service_wrong_contract_raises_503(response):
    with pytest.raises(DependencyUnavailable):
        _run(_clients(lambda r: response).get_job(JOB_ID))


def test_user_service_wrong_contract_raises_503():
    with pytest.raises(DependencyUnavailable):
        _run(_clients(lambda r: httpx.Response(200, json=[])).get_user(USER_ID))


def test_get_user_sends_internal_token(monkeypatch):
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")
    seen = {}

    def handler(request):
        seen["token"] = request.headers.get("X-Internal-Token")
        seen["path"] = request.url.path
        return httpx.Response(
            200,
            json={
                "id": str(USER_ID),
                "email": "an@example.com",
                "role": "candidate",
                "is_active": True,
                "display_name": "Nguyễn Văn An",
            },
        )

    user = _run(_clients(handler).get_user(USER_ID))

    assert seen == {"token": "secret-token", "path": f"/api/users/internal/{USER_ID}"}
    assert user.email == "an@example.com"
    assert user.display_name == "Nguyễn Văn An"


def test_get_user_404_returns_none():
    assert _run(_clients(lambda r: httpx.Response(404)).get_user(USER_ID)) is None


def test_get_user_wrong_token_raises_503():
    with pytest.raises(DependencyUnavailable):
        _run(_clients(lambda r: httpx.Response(403)).get_user(USER_ID))
