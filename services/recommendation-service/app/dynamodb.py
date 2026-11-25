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
    """Bảng sự kiện hành vi (VIEW/CLICK/APPLY): PK `user_id`, SK `sk` = `<timestamp>#<event_id>`.

    Thiết kế: docs/db/recommendation-db.md. Local: tạo bảng bằng scripts/init_dynamodb.py.
    """
    return get_dynamodb().Table(settings.events_table_name)
