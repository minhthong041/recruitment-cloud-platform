"""Test scripts/init_dynamodb.py bằng moto (DynamoDB giả lập trong bộ nhớ, không cần Docker)."""

import importlib.util
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "init_dynamodb.py"


def _load_script():
    spec = importlib.util.spec_from_file_location("init_dynamodb", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


init_dynamodb = _load_script()


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with mock_aws():
        yield boto3.client("dynamodb", region_name="ap-southeast-1")


def _definitions():
    return init_dynamodb.table_definitions("notifications", "recommendation-events")


def test_creates_both_tables_with_ttl(client):
    result = init_dynamodb.ensure_tables(client, _definitions())

    assert result == {"notifications": "created", "recommendation-events": "created"}
    for name in result:
        table = client.describe_table(TableName=name)["Table"]
        assert [k["AttributeName"] for k in table["KeySchema"]] == ["user_id", "sk"]
        assert table["BillingModeSummary"]["BillingMode"] == "PAY_PER_REQUEST"
        ttl = client.describe_time_to_live(TableName=name)["TimeToLiveDescription"]
        assert ttl["TimeToLiveStatus"] == "ENABLED"
        assert ttl["AttributeName"] == "expires_at"


def test_notifications_has_unread_index(client):
    init_dynamodb.ensure_tables(client, _definitions())

    table = client.describe_table(TableName="notifications")["Table"]
    (index,) = table["GlobalSecondaryIndexes"]
    assert index["IndexName"] == "unread-index"
    assert [k["AttributeName"] for k in index["KeySchema"]] == ["unread_user_id", "sk"]


def test_running_twice_is_idempotent(client):
    init_dynamodb.ensure_tables(client, _definitions())
    client.put_item(TableName="notifications", Item={"user_id": {"S": "u1"}, "sk": {"S": "s1"}})

    result = init_dynamodb.ensure_tables(client, _definitions())

    assert result == {"notifications": "exists", "recommendation-events": "exists"}
    assert client.scan(TableName="notifications")["Count"] == 1


def test_recreate_drops_existing_data(client):
    init_dynamodb.ensure_tables(client, _definitions())
    client.put_item(TableName="notifications", Item={"user_id": {"S": "u1"}, "sk": {"S": "s1"}})

    result = init_dynamodb.ensure_tables(client, _definitions(), recreate=True)

    assert result["notifications"] == "recreated"
    assert client.scan(TableName="notifications")["Count"] == 0


def test_refuses_real_aws_endpoint(monkeypatch):
    monkeypatch.setenv("DYNAMODB_ENDPOINT_URL", "https://dynamodb.ap-southeast-1.amazonaws.com")
    assert init_dynamodb.main([]) == 2
