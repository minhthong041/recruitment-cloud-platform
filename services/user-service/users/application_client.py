"""Gọi Application Service để biết ứng viên đã nộp vào tin của nhà tuyển dụng chưa.

Database-per-service: không đọc application_db. Trên AWS gọi qua ECS Service Connect, URL lấy từ
biến môi trường APPLICATION_SERVICE_URL, kèm header X-Internal-Token.
"""

import http.client
import json
import logging
from urllib.request import Request, urlopen

from django.conf import settings

logger = logging.getLogger(__name__)


class ApplicationServiceUnavailable(Exception):
    """Application Service không trả lời, lỗi hoặc trả dữ liệu sai định dạng."""


def has_applied(employer_id, candidate_id):
    """True khi ứng viên có ít nhất một hồ sơ (mọi trạng thái) vào tin của nhà tuyển dụng này."""
    base = settings.APPLICATION_SERVICE_URL.rstrip("/")
    url = f"{base}/api/applications/internal/employers/{employer_id}/candidates/{candidate_id}"
    request = Request(url, headers={"X-Internal-Token": settings.INTERNAL_API_TOKEN})
    try:
        with urlopen(request, timeout=settings.APPLICATION_SERVICE_TIMEOUT) as response:
            data = json.load(response)
        value = data["has_applied"]
        if not isinstance(value, bool):
            raise TypeError("has_applied phải là boolean")
        return value
    # Giống job_client: OSError gồm HTTPError (kể cả 403 do sai token), timeout, mất kết nối.
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError) as exc:
        logger.warning("Không gọi được Application Service %s: %s", url, exc)
        raise ApplicationServiceUnavailable from exc
