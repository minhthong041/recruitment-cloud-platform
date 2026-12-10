"""Fixture dùng chung: DynamoDB và SES giả lập bằng moto.

Bảng `notifications` tạo bằng đúng định nghĩa của scripts/init_dynamodb.py (cùng cấu hình với
DynamoDB Local và Terraform), nên test kiểm luôn GSI `unread-index`.
"""

import importlib.util
from pathlib import Path

import boto3
import notifications
import pytest
from moto import mock_aws

REPO_ROOT = Path(__file__).resolve().parents[3]
REGION = "ap-southeast-1"
TABLE = "notifications-test"
SENDER = "no-reply@example.com"


def _table_definition():
    spec = importlib.util.spec_from_file_location(
        "init_dynamodb", REPO_ROOT / "scripts" / "init_dynamodb.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    [definition] = [
        d for d in module.table_definitions(TABLE, "events-unused") if d["TableName"] == TABLE
    ]
    return definition


@pytest.fixture
def aws(monkeypatch):
    for name, value in {
        "AWS_ACCESS_KEY_ID": "testing",
        "AWS_SECRET_ACCESS_KEY": "testing",
        "AWS_REGION": REGION,
        "NOTIFICATIONS_TABLE": TABLE,
        "SES_SENDER_EMAIL": SENDER,
        "FRONTEND_BASE_URL": "https://web.example.com/",
    }.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("DYNAMODB_ENDPOINT_URL", raising=False)

    with mock_aws():
        boto3.client("dynamodb", region_name=REGION).create_table(**_table_definition())
        boto3.client("ses", region_name=REGION).verify_email_identity(EmailAddress=SENDER)
        notifications.reset_clients()
        yield boto3.resource("dynamodb", region_name=REGION).Table(TABLE)
    notifications.reset_clients()
