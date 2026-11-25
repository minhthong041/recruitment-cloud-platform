"""Service ghi/đọc được bảng recommendation-events do scripts/init_dynamodb.py tạo."""

import importlib.util
from pathlib import Path

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

from app import dynamodb
from app.config import settings

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "init_dynamodb.py"


def _create_tables(region):
    spec = importlib.util.spec_from_file_location("init_dynamodb", SCRIPT)
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    client = boto3.client("dynamodb", region_name=region)
    script.ensure_tables(
        client, script.table_definitions("notifications", settings.events_table_name)
    )


@pytest.fixture
def events_table(monkeypatch):
    # moto chỉ chặn request tới endpoint AWS, nên bỏ endpoint DynamoDB Local (nếu .env có).
    monkeypatch.setattr(settings, "dynamodb_endpoint_url", None)
    monkeypatch.setattr(settings, "aws_access_key_id", "testing")
    monkeypatch.setattr(settings, "aws_secret_access_key", "testing")
    dynamodb.get_dynamodb.cache_clear()
    with mock_aws():
        _create_tables(settings.aws_region)
        yield dynamodb.get_events_table()
    dynamodb.get_dynamodb.cache_clear()


def test_write_then_query_latest_events(events_table):
    for sk, event_type in [
        ("2026-11-19T08:00:00.000Z#e1", "VIEW"),
        ("2026-11-19T09:00:00.000Z#e2", "APPLY"),
        ("2026-11-18T08:00:00.000Z#e3", "VIEW"),
    ]:
        events_table.put_item(
            Item={
                "user_id": "u1",
                "sk": sk,
                "event_type": event_type,
                "job_id": "j1",
                "skills": {"python", "django"},
                "expires_at": 1795000000,
            }
        )
    events_table.put_item(Item={"user_id": "u2", "sk": "2026-11-19T10:00:00.000Z#e4"})

    items = events_table.query(
        KeyConditionExpression=Key("user_id").eq("u1"), ScanIndexForward=False, Limit=50
    )["Items"]

    assert [item["sk"].split("#")[1] for item in items] == ["e2", "e1", "e3"]
    assert items[0]["skills"] == {"python", "django"}
