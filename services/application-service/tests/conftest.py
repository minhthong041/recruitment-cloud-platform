"""Cấu hình chung cho mọi test của application-service."""

import pytest

from app import events, storage
from app.config import settings
from tests.constants import TEST_REGION


def _clear_cached_clients():
    # Client S3/SQS dùng chung được tạo một lần (@lru_cache) theo settings.aws_region lúc đó:
    # xóa cache để client không giữ region của test khác.
    storage._shared_client.cache_clear()
    events._shared_client.cache_clear()


@pytest.fixture(autouse=True)
def fixed_aws_region(monkeypatch):
    monkeypatch.setattr(settings, "aws_region", TEST_REGION)
    _clear_cached_clients()
    yield
    _clear_cached_clients()
