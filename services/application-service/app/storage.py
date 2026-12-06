"""S3 client dùng chung (CV bucket private, media bucket chỉ CloudFront đọc).

Trên AWS quyền lấy từ task role (C cấp `s3:PutObject`, `s3:GetObject` trên 2 bucket ở việc 26).
Test thay client bằng moto qua `app.dependency_overrides[get_s3_client]`.
"""

from functools import lru_cache

import boto3
from botocore.config import Config

from app.config import settings


def make_s3_client():
    # Ký SigV4 và dùng endpoint theo region (bucket.s3.<region>.amazonaws.com): bucket nhận POST
    # thẳng, không bị redirect từ endpoint global (redirect làm hỏng upload từ trình duyệt).
    return boto3.client(
        "s3",
        region_name=settings.aws_region,
        endpoint_url=f"https://s3.{settings.aws_region}.amazonaws.com",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


@lru_cache
def _shared_client():
    return make_s3_client()


def get_s3_client():
    """FastAPI dependency."""
    return _shared_client()
