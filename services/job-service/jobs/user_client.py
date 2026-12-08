"""Gọi User Service để sao chép tên, logo công ty vào tin (không đọc user_db).

Trên AWS gọi qua ECS Service Connect, URL lấy từ biến môi trường USER_SERVICE_URL.
`GET /api/users/{id}/company-profile` là API công khai nên không cần token.
"""

import http.client
import json
import logging
import uuid
from dataclasses import dataclass
from urllib.error import HTTPError
from urllib.request import urlopen

from django.conf import settings

logger = logging.getLogger(__name__)


class UserServiceUnavailable(Exception):
    """User Service không trả lời, lỗi hoặc trả dữ liệu sai định dạng."""


@dataclass(frozen=True)
class CompanyInfo:
    company_name: str
    logo_key: str | None


def _is_profile_not_found(error: HTTPError) -> bool:
    """404 của User Service có body `{"detail": ...}` (DRF). 404 khác (sai URL, proxy, Service
    Connect cấu hình lệch) là lỗi hạ tầng, không được coi là "chưa có hồ sơ công ty"."""
    try:
        body = json.load(error)
    except (OSError, ValueError, http.client.HTTPException):
        return False
    return isinstance(body, dict) and "detail" in body


def fetch_company(employer_id: uuid.UUID) -> CompanyInfo | None:
    """Hồ sơ công ty của nhà tuyển dụng; chưa tạo hồ sơ (User Service trả 404) thì None."""
    url = f"{settings.USER_SERVICE_URL.rstrip('/')}/api/users/{employer_id}/company-profile"
    try:
        with urlopen(url, timeout=settings.USER_SERVICE_TIMEOUT) as response:
            data = json.load(response)
        company_name = data["company_name"]
        logo_key = data.get("logo_key")
        if not isinstance(company_name, str) or not company_name:
            raise ValueError("company_name rỗng")
        if logo_key is not None and not isinstance(logo_key, str):
            raise ValueError("logo_key sai kiểu")
        return CompanyInfo(company_name=company_name, logo_key=logo_key)
    except HTTPError as exc:
        if exc.code == 404 and _is_profile_not_found(exc):
            return None
        logger.warning("User Service trả %s cho %s", exc.code, url)
        raise UserServiceUnavailable from exc
    # OSError gồm URLError, timeout, mất kết nối; http.client.HTTPException gồm IncompleteRead,
    # BadStatusLine, InvalidURL; ValueError/KeyError/TypeError/AttributeError: JSON sai định dạng.
    except (
        OSError,
        http.client.HTTPException,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
    ) as exc:
        logger.warning("Không gọi được User Service %s: %s", url, exc)
        raise UserServiceUnavailable from exc
