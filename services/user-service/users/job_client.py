"""Gọi Job Service để lấy tên kỹ năng (database-per-service: không đọc job_db).

Trên AWS gọi qua ECS Service Connect, URL lấy từ biến môi trường JOB_SERVICE_URL.
"""

import json
import logging
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from django.conf import settings

logger = logging.getLogger(__name__)


class JobServiceUnavailable(Exception):
    """Job Service không trả lời, lỗi hoặc trả dữ liệu sai định dạng."""


def fetch_skills(ids):
    """Trả {skill_id: {"name", "slug"}} cho id có trong danh mục; id không tồn tại bị bỏ qua."""
    ids = sorted(set(ids))
    if not ids:
        return {}
    query = urlencode({"ids": ",".join(str(i) for i in ids)})
    url = f"{settings.JOB_SERVICE_URL.rstrip('/')}/api/jobs/skills?{query}"
    try:
        with urlopen(url, timeout=settings.JOB_SERVICE_TIMEOUT) as response:
            data = json.load(response)
        return {
            int(item["id"]): {"name": item["name"], "slug": item["slug"]}
            for item in data
            if int(item["id"]) in ids
        }
    # URLError gồm cả HTTPError (4xx/5xx); TimeoutError khi đọc chậm; còn lại là JSON sai định dạng.
    except (URLError, TimeoutError, OSError, ValueError, KeyError, TypeError) as exc:
        logger.warning("Không gọi được Job Service %s: %s", url, exc)
        raise JobServiceUnavailable from exc
