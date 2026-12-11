"""Gọi Job Service, User Service (trên AWS qua ECS Service Connect, URL từ `JOB_SERVICE_URL`,
`USER_SERVICE_URL`; API nội bộ kèm header `X-Internal-Token`).

Không đọc database của service khác. Job Service không trả lời, quá thời gian, lỗi 5xx hoặc trả
dữ liệu sai hợp đồng → DependencyUnavailable (503). User Service lỗi thì không ném lỗi: gợi ý chuyển
sang chiến lược `latest`.
"""

import logging
import uuid
from dataclasses import dataclass

import httpx
from fastapi import HTTPException, Request, status
from pydantic import BaseModel, TypeAdapter, ValidationError

from app.config import settings
from app.recommender import OpenJob

logger = logging.getLogger(__name__)

# Số tin đang mở lấy về để chấm điểm (Job Service cho tối đa 500).
OPEN_JOBS_LIMIT = 200


class DependencyUnavailable(HTTPException):
    def __init__(self, service: str):
        super().__init__(
            status.HTTP_503_SERVICE_UNAVAILABLE, f"{service} tạm thời không trả lời, thử lại sau."
        )


@dataclass(frozen=True)
class JobSnapshot:
    """Các trường của tin được chép vào sự kiện hành vi (docs/db/recommendation-db.md)."""

    id: uuid.UUID
    skills: frozenset[str]  # slug kỹ năng
    province_code: str | None
    work_model: str | None


def create_http_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    """AsyncClient dùng chung cả vòng đời app (mở/đóng trong lifespan ở app.main).

    Tạo client mới mỗi request thì lần nào cũng nạp lại chứng chỉ TLS (chặn event loop) và mở
    kết nối mới; client chung tái dùng cả hai.
    """
    return httpx.AsyncClient(transport=transport, timeout=settings.service_timeout_seconds)


class ServiceClients:
    """Bọc AsyncClient dùng chung; test truyền client có httpx.MockTransport hoặc dùng lớp giả."""

    def __init__(self, http_client: httpx.AsyncClient):
        self._http = http_client

    async def get_job(self, job_id: uuid.UUID) -> JobSnapshot | None:
        """Tin không tồn tại (hoặc là Draft) → None.

        Chỉ coi 404 có body `{"detail": ...}` của Job Service là "không có tin"; 404 khác
        (route sai, chưa deploy) là lỗi cấu hình → 503.
        """
        url = f"{settings.job_service_url.rstrip('/')}/api/jobs/{job_id}"
        try:
            response = await self._http.get(url)
        except httpx.HTTPError as exc:
            logger.warning("Gọi Job Service lỗi: %s %r", url, exc)
            raise DependencyUnavailable("Job Service") from exc

        if response.status_code == 404 and _is_detail_body(response):
            return None
        if response.status_code != 200:
            logger.warning("Job Service trả %s cho %s", response.status_code, url)
            raise DependencyUnavailable("Job Service")
        try:
            data = response.json()
            province = data.get("province") or {}
            return JobSnapshot(
                id=uuid.UUID(data["id"]),
                skills=frozenset(skill["slug"] for skill in data.get("skills") or []),
                province_code=province.get("code"),
                work_model=data.get("work_model"),
            )
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            logger.error("Job Service trả dữ liệu không đúng hợp đồng cho %s: %r", url, exc)
            raise DependencyUnavailable("Job Service") from exc

    async def list_open_jobs(self, limit: int = OPEN_JOBS_LIMIT) -> list[OpenJob]:
        """`GET /api/jobs/internal/open-with-skills`: tin đang mở, mới nhất trước, kèm `skill_ids`.

        Mọi lỗi (mạng, 403 do sai token, 5xx, sai hợp đồng) → 503: không có nguồn tin để gợi ý.
        """
        url = f"{settings.job_service_url.rstrip('/')}/api/jobs/internal/open-with-skills"
        try:
            response = await self._http.get(
                url, params={"limit": limit}, headers=_internal_headers()
            )
        except httpx.HTTPError as exc:
            logger.warning("Gọi Job Service lỗi: %s %r", url, exc)
            raise DependencyUnavailable("Job Service") from exc

        if response.status_code != 200:
            logger.warning("Job Service trả %s cho %s", response.status_code, url)
            raise DependencyUnavailable("Job Service")
        try:
            return _OPEN_JOBS.validate_json(response.content)
        except ValidationError as exc:
            logger.error("Job Service trả dữ liệu không đúng hợp đồng cho %s: %r", url, exc)
            raise DependencyUnavailable("Job Service") from exc

    async def get_candidate_skill_ids(self, user_id: uuid.UUID) -> set[int] | None:
        """`GET /api/users/internal/{id}/skills`: `skill_id` trong hồ sơ ứng viên.

        Chưa có bản ghi users (404 có `detail`) → tập rỗng. User Service lỗi → None, không ném lỗi:
        gợi ý vẫn trả được bằng chiến lược `latest`.
        """
        url = f"{settings.user_service_url.rstrip('/')}/api/users/internal/{user_id}/skills"
        try:
            response = await self._http.get(url, headers=_internal_headers())
        except httpx.HTTPError as exc:
            logger.warning("Gọi User Service lỗi: %s %r", url, exc)
            return None

        if response.status_code == 404 and _is_detail_body(response):
            return set()
        if response.status_code != 200:
            logger.warning("User Service trả %s cho %s", response.status_code, url)
            return None
        try:
            return {item.skill_id for item in _CANDIDATE_SKILLS.validate_json(response.content)}
        except ValidationError as exc:
            logger.error("User Service trả dữ liệu không đúng hợp đồng cho %s: %r", url, exc)
            return None


class _CandidateSkill(BaseModel):
    skill_id: int


_OPEN_JOBS = TypeAdapter(list[OpenJob])
_CANDIDATE_SKILLS = TypeAdapter(list[_CandidateSkill])


def _internal_headers() -> dict[str, str]:
    return {"X-Internal-Token": settings.internal_api_token}


def _is_detail_body(response: httpx.Response) -> bool:
    try:
        body = response.json()
    except ValueError:
        return False
    return isinstance(body, dict) and "detail" in body


def get_service_clients(request: Request) -> ServiceClients:
    """FastAPI dependency dùng client chung `app.state.http_client`; test ghi đè bằng
    app.dependency_overrides."""
    return ServiceClients(request.app.state.http_client)
