"""Gọi Job Service (trên AWS qua ECS Service Connect, URL từ `JOB_SERVICE_URL`).

Không đọc database của service khác. Service kia không trả lời, quá thời gian, lỗi 5xx hoặc trả
dữ liệu sai hợp đồng → DependencyUnavailable (503).
"""

import logging
import uuid
from dataclasses import dataclass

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
class JobSnapshot:
    """Các trường của tin được chép vào sự kiện hành vi (docs/db/recommendation-db.md)."""

    id: uuid.UUID
    skills: frozenset[str]  # slug kỹ năng
    province_code: str | None
    work_model: str | None


class ServiceClients:
    """Mỗi lời gọi mở một AsyncClient ngắn; test thay bằng httpx.MockTransport hoặc lớp giả."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        self._transport = transport

    async def get_job(self, job_id: uuid.UUID) -> JobSnapshot | None:
        """Tin không tồn tại (hoặc là Draft) → None.

        Chỉ coi 404 có body `{"detail": ...}` của Job Service là "không có tin"; 404 khác
        (route sai, chưa deploy) là lỗi cấu hình → 503.
        """
        url = f"{settings.job_service_url.rstrip('/')}/api/jobs/{job_id}"
        try:
            async with httpx.AsyncClient(
                transport=self._transport, timeout=settings.service_timeout_seconds
            ) as client:
                response = await client.get(url)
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


def _is_detail_body(response: httpx.Response) -> bool:
    try:
        body = response.json()
    except ValueError:
        return False
    return isinstance(body, dict) and "detail" in body


def get_service_clients() -> ServiceClients:
    """FastAPI dependency; test ghi đè bằng app.dependency_overrides."""
    return ServiceClients()
