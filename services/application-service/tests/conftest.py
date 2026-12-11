"""Cấu hình chung cho mọi test của application-service."""

import pytest

from app.config import settings

# Region cố định cho test (moto S3/SQS), không phụ thuộc AWS_REGION trong .env hay môi trường:
# với us-east-1, S3 từ chối CreateBucketConfiguration={"LocationConstraint": "us-east-1"}.
TEST_REGION = "ap-southeast-1"


@pytest.fixture(autouse=True)
def fixed_aws_region(monkeypatch):
    monkeypatch.setattr(settings, "aws_region", TEST_REGION)
