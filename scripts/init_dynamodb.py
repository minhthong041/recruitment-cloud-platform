"""Tạo các bảng DynamoDB trên DynamoDB Local, cùng cấu hình với Terraform trên AWS.

  - notifications          : docs/db/notification-db.md   (PK user_id, SK sk, GSI unread-index, TTL)
  - recommendation-events  : docs/db/recommendation-db.md (PK user_id, SK sk, TTL)

Chạy (cần boto3, dùng venv của recommendation-service hoặc notification-service):
  docker compose up -d dynamodb
  services/recommendation-service/.venv/Scripts/python.exe scripts/init_dynamodb.py   # Windows
  services/recommendation-service/.venv/bin/python scripts/init_dynamodb.py           # macOS/Linux

`docker compose up` tự chạy script này qua service `dynamodb-init`.
Chạy lại nhiều lần không sao: bảng đã có thì bỏ qua. `--recreate` để xóa và tạo lại (mất dữ liệu).

Biến môi trường (đều có mặc định cho máy local):
  DYNAMODB_ENDPOINT_URL  http://localhost:8000
  NOTIFICATIONS_TABLE    notifications
  EVENTS_TABLE_NAME      recommendation-events
  AWS_REGION             ap-southeast-1
"""

import argparse
import os
import sys
import time
from urllib.parse import urlparse

import boto3
from botocore.exceptions import (
    ClientError,
    ConnectionClosedError,
    ConnectTimeoutError,
    EndpointConnectionError,
    ReadTimeoutError,
)

# Lỗi mạng tạm thời khi DynamoDB Local chưa sẵn sàng (cổng mở nhưng đóng kết nối, phản hồi chậm...).
CONNECTION_ERRORS = (
    EndpointConnectionError,
    ConnectionClosedError,
    ConnectTimeoutError,
    ReadTimeoutError,
)

# Chỉ chạy với DynamoDB Local: máy mình hoặc container `dynamodb` trong docker compose.
# Dùng danh sách cho phép thay vì chặn tên miền AWS, vì AWS có nhiều dạng endpoint
# (amazonaws.com, api.aws, ...) mà --recreate thì xóa bảng.
ALLOWED_HOSTS = {"localhost", "127.0.0.1", "dynamodb"}

KEY_ATTRIBUTES = [
    {"AttributeName": "user_id", "AttributeType": "S"},
    {"AttributeName": "sk", "AttributeType": "S"},
]
KEY_SCHEMA = [
    {"AttributeName": "user_id", "KeyType": "HASH"},
    {"AttributeName": "sk", "KeyType": "RANGE"},
]
TTL_ATTRIBUTE = "expires_at"


def table_definitions(notifications_table: str, events_table: str) -> list[dict]:
    """Tham số create_table cho từng bảng. Đổi ở đây thì đổi cả Terraform và docs/db."""
    return [
        {
            "TableName": notifications_table,
            "BillingMode": "PAY_PER_REQUEST",
            "AttributeDefinitions": [
                *KEY_ATTRIBUTES,
                {"AttributeName": "unread_user_id", "AttributeType": "S"},
            ],
            "KeySchema": KEY_SCHEMA,
            "GlobalSecondaryIndexes": [
                {
                    # Sparse index: chỉ item chưa đọc mới có unread_user_id.
                    "IndexName": "unread-index",
                    "KeySchema": [
                        {"AttributeName": "unread_user_id", "KeyType": "HASH"},
                        {"AttributeName": "sk", "KeyType": "RANGE"},
                    ],
                    "Projection": {"ProjectionType": "ALL"},
                }
            ],
        },
        {
            "TableName": events_table,
            "BillingMode": "PAY_PER_REQUEST",
            "AttributeDefinitions": KEY_ATTRIBUTES,
            "KeySchema": KEY_SCHEMA,
        },
    ]


def make_client(endpoint_url: str | None, region: str):
    # DynamoDB Local chấp nhận khóa bất kỳ; chỉ dùng "local" khi máy không có sẵn credentials.
    return boto3.client(
        "dynamodb",
        endpoint_url=endpoint_url,
        region_name=region,
        aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "local"),
        aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "local"),
    )


def wait_for_endpoint(client, timeout_seconds: float = 30) -> None:
    """DynamoDB Local cần vài giây để khởi động sau `docker compose up`."""
    deadline = time.monotonic() + timeout_seconds
    while True:
        try:
            client.list_tables(Limit=1)
            return
        except CONNECTION_ERRORS:
            if time.monotonic() >= deadline:
                raise
            time.sleep(1)


def ensure_tables(client, definitions: list[dict], recreate: bool = False) -> dict[str, str]:
    """Tạo bảng còn thiếu và bật TTL. Trả về {tên bảng: "created" | "exists" | "recreated"}."""
    existing = set(client.list_tables()["TableNames"])
    result = {}
    for definition in definitions:
        name = definition["TableName"]
        status = "created"
        if name in existing:
            if not recreate:
                result[name] = "exists"
                continue
            client.delete_table(TableName=name)
            client.get_waiter("table_not_exists").wait(TableName=name)
            status = "recreated"

        client.create_table(**definition)
        client.get_waiter("table_exists").wait(TableName=name)
        enable_ttl(client, name)
        result[name] = status
    return result


def enable_ttl(client, table_name: str) -> None:
    try:
        client.update_time_to_live(
            TableName=table_name,
            TimeToLiveSpecification={"Enabled": True, "AttributeName": TTL_ATTRIBUTE},
        )
    except ClientError as exc:
        # TTL đã bật sẵn: không phải lỗi.
        if "already enabled" not in str(exc):
            raise


def is_local_endpoint(endpoint: str) -> bool:
    return urlparse(endpoint).hostname in ALLOWED_HOSTS


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Tạo bảng DynamoDB cho môi trường local.")
    parser.add_argument("--recreate", action="store_true", help="Xóa và tạo lại bảng (mất dữ liệu)")
    args = parser.parse_args(argv)

    endpoint = os.environ.get("DYNAMODB_ENDPOINT_URL") or "http://localhost:8000"
    if not is_local_endpoint(endpoint):
        print(
            f"Từ chối chạy với {endpoint}: script chỉ dành cho DynamoDB Local "
            f"(host {', '.join(sorted(ALLOWED_HOSTS))}); bảng trên AWS do Terraform tạo.",
            file=sys.stderr,
        )
        return 2

    client = make_client(endpoint, os.environ.get("AWS_REGION", "ap-southeast-1"))
    try:
        wait_for_endpoint(client)
    except CONNECTION_ERRORS:
        print(
            f"Không kết nối được {endpoint}. Đã chạy `docker compose up -d dynamodb` chưa?",
            file=sys.stderr,
        )
        return 1

    definitions = table_definitions(
        os.environ.get("NOTIFICATIONS_TABLE", "notifications"),
        os.environ.get("EVENTS_TABLE_NAME", "recommendation-events"),
    )
    for name, status in ensure_tables(client, definitions, recreate=args.recreate).items():
        print(f"{name}: {status}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
