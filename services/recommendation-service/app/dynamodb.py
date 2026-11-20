from functools import lru_cache

import boto3

from app.config import settings


@lru_cache
def get_dynamodb():
    return boto3.resource(
        "dynamodb",
        region_name=settings.aws_region,
        endpoint_url=settings.dynamodb_endpoint_url,
        aws_access_key_id=settings.aws_access_key_id,
        aws_secret_access_key=settings.aws_secret_access_key,
    )


def get_events_table():
    """Bảng lưu sự kiện hành vi (view/click/apply). TODO (Đợt 1): chốt PK/SK theo docs/db."""
    return get_dynamodb().Table(settings.events_table_name)
