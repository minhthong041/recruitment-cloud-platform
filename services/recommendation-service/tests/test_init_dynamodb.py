"""Test scripts/init_dynamodb.py bằng moto (DynamoDB giả lập trong bộ nhớ, không cần Docker)."""

import importlib.util
import socket
import threading
from pathlib import Path

import boto3
import pytest
from botocore.exceptions import (
    ConnectionClosedError,
    ConnectTimeoutError,
    EndpointConnectionError,
    ReadTimeoutError,
)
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


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://dynamodb.ap-southeast-1.amazonaws.com",
        "https://dynamodb.ap-southeast-1.api.aws",
        "http://localhost.evil.example:8000",
        "http://10.0.0.5:8000",
    ],
)
def test_refuses_non_local_endpoint(monkeypatch, endpoint):
    monkeypatch.setenv("DYNAMODB_ENDPOINT_URL", endpoint)
    assert init_dynamodb.main(["--recreate"]) == 2


@pytest.mark.parametrize(
    "endpoint", ["http://localhost:8000", "http://127.0.0.1:8000", "http://dynamodb:8000"]
)
def test_accepts_local_endpoint(endpoint):
    assert init_dynamodb.is_local_endpoint(endpoint)


class _FlakyClient:
    """list_tables lỗi mạng vài lần đầu rồi mới thành công, như DynamoDB Local đang khởi động."""

    def __init__(self, errors):
        self.errors = list(errors)
        self.calls = 0

    def list_tables(self, **kwargs):
        self.calls += 1
        if self.errors:
            raise self.errors.pop(0)
        return {"TableNames": []}


def test_wait_retries_on_transient_connection_errors(monkeypatch):
    monkeypatch.setattr(init_dynamodb.time, "sleep", lambda _: None)
    client = _FlakyClient(
        [
            ConnectionClosedError(endpoint_url="http://localhost:8000"),
            ConnectTimeoutError(endpoint_url="http://localhost:8000"),
            ReadTimeoutError(endpoint_url="http://localhost:8000"),
            EndpointConnectionError(endpoint_url="http://localhost:8000"),
        ]
    )

    init_dynamodb.wait_for_endpoint(client)

    assert client.calls == 5


def test_main_reports_connection_closed_instead_of_crashing(monkeypatch):
    """Kịch bản của review: cổng mở nhưng đóng kết nối ngay → báo lỗi rõ ràng, mã thoát 1."""
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen()
        port = server.getsockname()[1]
        stop = threading.Event()

        def accept_and_close():
            server.settimeout(0.2)
            while not stop.is_set():
                try:
                    conn, _ = server.accept()
                    conn.close()
                except TimeoutError:
                    continue

        thread = threading.Thread(target=accept_and_close, daemon=True)
        thread.start()
        monkeypatch.setenv("DYNAMODB_ENDPOINT_URL", f"http://127.0.0.1:{port}")
        real_wait = init_dynamodb.wait_for_endpoint
        monkeypatch.setattr(
            init_dynamodb, "wait_for_endpoint", lambda c: real_wait(c, timeout_seconds=1)
        )
        try:
            assert init_dynamodb.main([]) == 1
        finally:
            stop.set()
            thread.join()
