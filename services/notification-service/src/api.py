"""Lambda phía sau API Gateway (HTTP API, payload 2.0): đọc / đánh dấu đã đọc thông báo in-app.

Hợp đồng: docs/openapi/notification-service.yaml. Bảng: docs/db/notification-db.md.

  GET   /api/notifications/health        công khai
  GET   /api/notifications               danh sách của tôi, mới nhất trước (cursor)
  GET   /api/notifications/unread-count  số chưa đọc (badge chuông)
  PATCH /api/notifications/{id}/read     đánh dấu một thông báo đã đọc
  POST  /api/notifications/read-all      đánh dấu tất cả đã đọc

Người gọi là claim `sub` trong `requestContext.authorizer.jwt.claims` (JWT Authorizer đã kiểm tra
token); mọi truy vấn đều theo `user_id = sub`, không nhận user id từ client.
Route đọc từ `rawPath` nên chạy được với cả route riêng lẻ lẫn route gộp. Route gộp cần cả
`ANY /api/notifications` (`{proxy+}` không khớp đường dẫn gốc) và `ANY /api/notifications/{proxy+}`,
cộng route công khai riêng `GET /api/notifications/health` (route cụ thể được ưu tiên hơn
`{proxy+}`).
"""

import base64
import binascii
import json
import logging
import os
import re
from decimal import Decimal

import notifications as n
from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

PREFIX = "/api/notifications"
UNREAD_INDEX = "unread-index"
DEFAULT_LIMIT = 20
MAX_LIMIT = 50
MARK_ALL_LIMIT = 200
# DynamoDB từ chối khóa chuỗi rỗng hoặc dài quá 1024 byte (sort key / khóa của GSI) bằng
# ValidationException; kiểm tra trước để id/cursor bị sửa tay trả 404/400 thay vì 503.
MAX_KEY_BYTES = 1024
READ_PATH = re.compile(rf"^{PREFIX}/(?P<id>[^/]+)/read$")


class HttpError(Exception):
    def __init__(self, status: int, body: dict):
        super().__init__(status, body)
        self.status = status
        self.body = body


def _json_default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, set):
        return sorted(value)
    raise TypeError(f"Khong chuyen duoc {type(value).__name__} sang JSON")


def response(status: int, body: dict) -> dict:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(body, ensure_ascii=False, default=_json_default),
    }


def lambda_handler(event, context):
    method = (event.get("requestContext", {}).get("http", {}).get("method") or "GET").upper()
    path = (event.get("rawPath") or "").rstrip("/") or "/"
    try:
        return route(method, path, event)
    except HttpError as exc:
        return response(exc.status, exc.body)
    except (ClientError, BotoCoreError):
        logger.exception("Loi DynamoDB khi xu ly %s %s", method, path)
        return response(503, {"detail": "Dịch vụ thông báo tạm thời không trả lời, thử lại sau."})


def route(method: str, path: str, event: dict) -> dict:
    if path == f"{PREFIX}/health" and method == "GET":
        return response(200, {"service": "notification-service", "status": "ok"})

    if path == PREFIX and method == "GET":
        return list_notifications(current_user(event), event.get("queryStringParameters") or {})
    if path == f"{PREFIX}/unread-count" and method == "GET":
        return response(200, {"count": count_unread(current_user(event))})
    if path == f"{PREFIX}/read-all" and method == "POST":
        return response(200, {"updated": mark_all_read(current_user(event))})
    match = READ_PATH.match(path)
    if match and method == "PATCH":
        return response(200, mark_read(current_user(event), match.group("id")))

    raise HttpError(404, {"detail": "Không tìm thấy."})


def current_user(event: dict) -> str:
    claims = (
        event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims") or {}
    )
    sub = claims.get("sub")
    if not sub:
        # Trên AWS không xảy ra: API Gateway trả 401 trước khi gọi Lambda.
        raise HttpError(401, {"message": "Unauthorized"})
    return sub


# ---------- Định dạng ----------


def _b64encode(raw: str) -> str:
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")


def _b64decode(value: str) -> str:
    padded = value + "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")


def _is_valid_sort_key(sk) -> bool:
    """Sort key thật có dạng `<occurred_at>#<event_id>` và không quá giới hạn khóa của DynamoDB."""
    return isinstance(sk, str) and "#" in sk and len(sk.encode("utf-8")) <= MAX_KEY_BYTES


def notification_id(sk: str) -> str:
    """`id` trả cho client = base64url (không đệm) của sort key `<occurred_at>#<event_id>`."""
    return _b64encode(sk)


def to_notification(item: dict) -> dict:
    return {
        "id": notification_id(item["sk"]),
        "type": item["type"],
        "title": item["title"],
        "content": item["content"],
        "link": item.get("link"),
        "data": item.get("data", {}),
        "is_read": bool(item.get("is_read", False)),
        "read_at": item.get("read_at"),
        "created_at": item["created_at"],
    }


# ---------- Danh sách ----------


def _parse_limit(raw) -> int:
    if raw is None or raw == "":
        return DEFAULT_LIMIT
    try:
        limit = int(raw)
    except (TypeError, ValueError):
        raise HttpError(400, {"limit": ["Phải là số nguyên."]}) from None
    if not 1 <= limit <= MAX_LIMIT:
        raise HttpError(400, {"limit": [f"Phải từ 1 đến {MAX_LIMIT}."]})
    return limit


def _parse_bool(raw, field: str) -> bool:
    if raw is None or raw == "":
        return False
    value = str(raw).strip().lower()
    if value in {"true", "1"}:
        return True
    if value in {"false", "0"}:
        return False
    raise HttpError(400, {field: ["Phải là true hoặc false."]})


def encode_cursor(last_key: dict | None) -> str | None:
    if not last_key:
        return None
    return _b64encode(json.dumps(last_key, sort_keys=True, separators=(",", ":")))


def decode_cursor(raw: str, user_id: str, unread_only: bool) -> dict:
    """Con trỏ bị sửa, sai định dạng hoặc thuộc người khác → 400."""
    invalid = HttpError(400, {"detail": "cursor không hợp lệ."})
    try:
        key = json.loads(_b64decode(raw))
    except (ValueError, UnicodeDecodeError, binascii.Error):
        raise invalid from None
    expected = {"user_id", "sk", "unread_user_id"} if unread_only else {"user_id", "sk"}
    if not isinstance(key, dict) or set(key) != expected:
        raise invalid
    if not all(isinstance(v, str) for v in key.values()) or key["user_id"] != user_id:
        raise invalid
    if unread_only and key["unread_user_id"] != user_id:
        raise invalid
    if not _is_valid_sort_key(key["sk"]):
        raise invalid
    return key


def list_notifications(user_id: str, params: dict) -> dict:
    limit = _parse_limit(params.get("limit"))
    unread_only = _parse_bool(params.get("unread_only"), "unread_only")
    query = {"ScanIndexForward": False, "Limit": limit}
    if unread_only:
        query["IndexName"] = UNREAD_INDEX
        query["KeyConditionExpression"] = Key("unread_user_id").eq(user_id)
    else:
        query["KeyConditionExpression"] = Key("user_id").eq(user_id)
    if params.get("cursor"):
        query["ExclusiveStartKey"] = decode_cursor(params["cursor"], user_id, unread_only)

    result = n.get_table().query(**query)
    return response(
        200,
        {
            "items": [to_notification(item) for item in result.get("Items", [])],
            "next_cursor": encode_cursor(result.get("LastEvaluatedKey")),
        },
    )


# ---------- Chưa đọc / đánh dấu đã đọc ----------


def _unread_pages(user_id: str, **extra):
    query = {
        "IndexName": UNREAD_INDEX,
        "KeyConditionExpression": Key("unread_user_id").eq(user_id),
        **extra,
    }
    while True:
        result = n.get_table().query(**query)
        yield result
        if not result.get("LastEvaluatedKey"):
            return
        query["ExclusiveStartKey"] = result["LastEvaluatedKey"]


def count_unread(user_id: str) -> int:
    return sum(page.get("Count", 0) for page in _unread_pages(user_id, Select="COUNT"))


def _set_read(user_id: str, sk: str, now: str) -> dict:
    """Idempotent: đã đọc thì giữ nguyên `read_at` lần đầu."""
    return n.get_table().update_item(
        Key={"user_id": user_id, "sk": sk},
        UpdateExpression="SET is_read = :t, read_at = if_not_exists(read_at, :now) "
        "REMOVE unread_user_id",
        ConditionExpression="attribute_exists(sk)",
        ExpressionAttributeValues={":t": True, ":now": now},
        ReturnValues="ALL_NEW",
    )["Attributes"]


def mark_read(user_id: str, raw_id: str) -> dict:
    not_found = HttpError(404, {"detail": "Không tìm thấy thông báo."})
    try:
        sk = _b64decode(raw_id)
    except (ValueError, UnicodeDecodeError, binascii.Error):
        raise not_found from None
    if not _is_valid_sort_key(sk):
        raise not_found
    try:
        item = _set_read(user_id, sk, n.iso_z(n.utc_now()))
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            # Không có item (user_id, sk): id sai hoặc thông báo của người khác.
            raise not_found from None
        raise
    return to_notification(item)


def mark_all_read(user_id: str) -> int:
    """Đánh dấu tối đa `MARK_ALL_LIMIT` thông báo chưa đọc mới nhất mỗi lần gọi.

    Mỗi item là một `UpdateItem` riêng, nên có trần để request không vượt timeout của Lambda;
    còn sót thì badge vẫn > 0 và người dùng bấm lại.
    """
    now = n.iso_z(n.utc_now())
    keys = []
    for page in _unread_pages(
        user_id, ProjectionExpression="sk", ScanIndexForward=False, Limit=MARK_ALL_LIMIT
    ):
        keys.extend(item["sk"] for item in page.get("Items", []))
        if len(keys) >= MARK_ALL_LIMIT:
            break
    keys = keys[:MARK_ALL_LIMIT]
    updated = 0
    for sk in keys:
        try:
            _set_read(user_id, sk, now)
        except ClientError as exc:
            # Vừa bị xóa (TTL) giữa lúc truy vấn và cập nhật: bỏ qua.
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
            continue
        updated += 1
    return updated
