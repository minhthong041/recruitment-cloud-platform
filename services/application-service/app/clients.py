"""Gọi Job Service và User Service (trên AWS qua ECS Service Connect, URL từ biến môi trường).

Không đọc database của service khác (database-per-service). Service kia không trả lời, quá thời gian
hoặc lỗi 5xx → DependencyUnavailable, router đổi thành 503 và không ghi gì vào database.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import date

import httpx
from fastapi import HTTPException, status

from app.config import settings

logger = logging.getLogger(__name__)


class DependencyUnavailable(HTTPException):
    def __init__(self, service: str):
        super().__init__(
            status.HTTP_503_SERVICE_UNAVAILABLE, f"{service} tạm thời không trả lời, thử lại sau."
        )


@dataclass(frozen=True)
class JobInfo:
    id: uuid.UUID
    title: str
    employer_id: uuid.UUID
    status: str
    deadline: date | None


@dataclass(frozen=True)
class UserInfo:
    id: uuid.UUID
    email: str
    display_name: str | None


class ServiceClients:
    """Mỗi lời gọi mở một AsyncClient ngắn; test thay bằng httpx.MockTransport."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        self._transport = transport

    async def _get(self, service: str, url: str, headers: dict | None = None) -> httpx.Response:
        try:
            async with httpx.AsyncClient(
                transport=self._transport, timeout=settings.service_timeout_seconds
            ) as client:
                response = await client.get(url, headers=headers)
        except httpx.HTTPError as exc:
            logger.warning("Gọi %s lỗi: %s %r", service, url, exc)
            raise DependencyUnavailable(service) from exc
        if response.status_code >= 500:
            logger.warning("%s trả %s cho %s", service, response.status_code, url)
            raise DependencyUnavailable(service)
        return response

    async def get_job(self, job_id: uuid.UUID) -> JobInfo | None:
        """Tin không tồn tại (hoặc là Draft, Job Service trả 404) → None."""
        url = f"{settings.job_service_url.rstrip('/')}/api/jobs/{job_id}"
        response = await self._get("Job Service", url)
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            logger.warning("Job Service trả %s cho %s", response.status_code, url)
            raise DependencyUnavailable("Job Service")
        try:
            data = response.json()
            deadline = data.get("deadline")
            return JobInfo(
                id=uuid.UUID(data["id"]),
                title=data["title"],
                employer_id=uuid.UUID(data["employer_id"]),
                status=data["status"],
                deadline=date.fromisoformat(deadline) if deadline else None,
            )
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            # Sai hợp đồng giữa hai service: báo 503 kèm log, không để thành lỗi 500 khó hiểu.
            logger.error("Job Service trả dữ liệu không đúng hợp đồng cho %s: %r", url, exc)
            raise DependencyUnavailable("Job Service") from exc

    async def get_user(self, user_id: uuid.UUID) -> UserInfo | None:
        """GET /api/users/internal/{id} kèm X-Internal-Token; chưa có bản ghi users → None."""
        url = f"{settings.user_service_url.rstrip('/')}/api/users/internal/{user_id}"
        headers = {"X-Internal-Token": settings.internal_api_token}
        response = await self._get("User Service", url, headers=headers)
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            # 403: INTERNAL_API_TOKEN hai bên không khớp (lỗi cấu hình, không phải lỗi người dùng).
            logger.error("User Service trả %s cho %s", response.status_code, url)
            raise DependencyUnavailable("User Service")
        try:
            data = response.json()
            return UserInfo(
                id=uuid.UUID(data["id"]), email=data["email"], display_name=data.get("display_name")
            )
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            logger.error("User Service trả dữ liệu không đúng hợp đồng cho %s: %r", url, exc)
            raise DependencyUnavailable("User Service") from exc


def get_service_clients() -> ServiceClients:
    """FastAPI dependency; test ghi đè bằng app.dependency_overrides."""
    return ServiceClients()
