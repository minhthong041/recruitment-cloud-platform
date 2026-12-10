import base64
import json

import pytest

import api
from api import lambda_handler

ME = "2f0c6a1e-4b7d-4e55-9c1a-8d5b7a1e2c3f"
OTHER = "7e6d5c4b-3333-4a1b-8c2d-3e4f5a6b7c8d"


def _event(method, path, sub=ME, query=None):
    event = {
        "rawPath": path,
        "requestContext": {"http": {"method": method}},
        "queryStringParameters": query,
    }
    if sub:
        event["requestContext"]["authorizer"] = {"jwt": {"claims": {"sub": sub}}}
    return event


def _call(method, path, **kwargs):
    result = lambda_handler(_event(method, path, **kwargs), None)
    return result["statusCode"], json.loads(result["body"])


def _put(table, user_id, minute, *, read=False, title=None):
    sk = f"2026-11-19T08:{minute:02d}:00Z#event-{minute:02d}"
    item = {
        "user_id": user_id,
        "sk": sk,
        "notification_id": f"event-{minute:02d}",
        "type": "APPLICATION_STATUS_CHANGED",
        "title": title or f"Thông báo {minute}",
        "content": "Hồ sơ ứng tuyển vị trí Backend Developer đã chuyển sang trạng thái Đã duyệt.",
        "link": "/candidate/applications",
        "data": {"job_title": "Backend Developer", "new_status": "Approved", "old_status": None},
        "is_read": read,
        "email_status": "SENT",
        "created_at": f"2026-11-19T08:{minute:02d}:01Z",
        "expires_at": 1_800_000_000,
    }
    if read:
        item["read_at"] = "2026-11-20T00:00:00Z"
    else:
        item["unread_user_id"] = user_id
    table.put_item(Item=item)
    return api.notification_id(sk)


def test_health_is_public(aws):
    status, body = _call("GET", "/api/notifications/health", sub=None)

    assert status == 200
    assert body == {"service": "notification-service", "status": "ok"}


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/notifications"),
        ("GET", "/api/notifications/unread-count"),
        ("POST", "/api/notifications/read-all"),
        ("PATCH", "/api/notifications/abc/read"),
    ],
)
def test_requires_sub_claim(aws, method, path):
    assert _call(method, path, sub=None)[0] == 401


def test_unknown_route_returns_404(aws):
    assert _call("GET", "/api/notifications/khong-co")[0] == 404
    assert _call("DELETE", "/api/notifications")[0] == 404


# ---------- Danh sách ----------


def test_list_returns_only_my_notifications_newest_first(aws):
    _put(aws, ME, 1)
    _put(aws, ME, 3, read=True)
    _put(aws, ME, 2)
    _put(aws, OTHER, 4)

    status, body = _call("GET", "/api/notifications")

    assert status == 200
    assert [item["title"] for item in body["items"]] == [
        "Thông báo 3",
        "Thông báo 2",
        "Thông báo 1",
    ]
    assert body["next_cursor"] is None
    first = body["items"][0]
    assert first == {
        "id": api.notification_id("2026-11-19T08:03:00Z#event-03"),
        "type": "APPLICATION_STATUS_CHANGED",
        "title": "Thông báo 3",
        "content": "Hồ sơ ứng tuyển vị trí Backend Developer đã chuyển sang trạng thái Đã duyệt.",
        "link": "/candidate/applications",
        "data": {"job_title": "Backend Developer", "new_status": "Approved", "old_status": None},
        "is_read": True,
        "read_at": "2026-11-20T00:00:00Z",
        "created_at": "2026-11-19T08:03:01Z",
    }
    assert "=" not in first["id"]


def test_list_paginates_with_cursor(aws):
    for minute in range(1, 6):
        _put(aws, ME, minute)

    status, page1 = _call("GET", "/api/notifications", query={"limit": "2"})
    _, page2 = _call(
        "GET", "/api/notifications", query={"limit": "2", "cursor": page1["next_cursor"]}
    )
    _, page3 = _call(
        "GET", "/api/notifications", query={"limit": "2", "cursor": page2["next_cursor"]}
    )

    titles = [item["title"] for page in (page1, page2, page3) for item in page["items"]]
    assert titles == [f"Thông báo {m}" for m in (5, 4, 3, 2, 1)]
    assert page3["next_cursor"] is None


def test_unread_only_uses_unread_index(aws):
    _put(aws, ME, 1)
    _put(aws, ME, 2, read=True)
    _put(aws, ME, 3)

    _, page1 = _call("GET", "/api/notifications", query={"unread_only": "true", "limit": "1"})
    _, page2 = _call(
        "GET",
        "/api/notifications",
        query={"unread_only": "true", "limit": "1", "cursor": page1["next_cursor"]},
    )

    assert [i["title"] for i in page1["items"] + page2["items"]] == ["Thông báo 3", "Thông báo 1"]
    assert all(not i["is_read"] for i in page1["items"] + page2["items"])


@pytest.mark.parametrize(
    ("query", "field"),
    [
        ({"limit": "0"}, "limit"),
        ({"limit": "51"}, "limit"),
        ({"limit": "abc"}, "limit"),
        ({"unread_only": "co"}, "unread_only"),
        ({"cursor": "khong-phai-base64!"}, "detail"),
        ({"cursor": base64.urlsafe_b64encode(b'{"a":1}').decode()}, "detail"),
    ],
)
def test_invalid_query_returns_400(aws, query, field):
    status, body = _call("GET", "/api/notifications", query=query)

    assert status == 400
    assert list(body) == [field]


def test_cursor_of_another_user_is_rejected(aws):
    for minute in range(1, 4):
        _put(aws, OTHER, minute)
    _, page = _call("GET", "/api/notifications", sub=OTHER, query={"limit": "1"})

    status, _ = _call("GET", "/api/notifications", query={"cursor": page["next_cursor"]})

    assert status == 400


def _cursor(key: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(key).encode()).decode().rstrip("=")


@pytest.mark.parametrize(
    "sk",
    ["", "khong-co-dau-thang", "2026-11-19T08:01:00Z#" + "x" * 1024],
    ids=["empty", "no-#", "too-long"],
)
def test_cursor_with_invalid_sort_key_is_rejected_before_dynamodb(aws, sk):
    # DynamoDB thật từ chối khóa rỗng hoặc > 1024 byte bằng ValidationException (moto không
    # kiểm tra), nên phải trả 400 trước khi gọi DynamoDB thay vì 503.
    status, body = _call(
        "GET", "/api/notifications", query={"cursor": _cursor({"user_id": ME, "sk": sk})}
    )

    assert status == 400
    assert list(body) == ["detail"]


# ---------- Chưa đọc ----------


def test_unread_count(aws):
    _put(aws, ME, 1)
    _put(aws, ME, 2)
    _put(aws, ME, 3, read=True)
    _put(aws, OTHER, 4)

    assert _call("GET", "/api/notifications/unread-count") == (200, {"count": 2})
    assert _call("GET", "/api/notifications/unread-count", sub=OTHER) == (200, {"count": 1})


def test_mark_read_is_idempotent_and_leaves_unread_index(aws):
    notification_id = _put(aws, ME, 1)
    _put(aws, ME, 2)

    status, body = _call("PATCH", f"/api/notifications/{notification_id}/read")

    assert status == 200
    assert body["id"] == notification_id
    assert body["is_read"] is True
    assert body["read_at"].endswith("Z")
    assert _call("GET", "/api/notifications/unread-count")[1] == {"count": 1}
    stored = aws.get_item(Key={"user_id": ME, "sk": "2026-11-19T08:01:00Z#event-01"})["Item"]
    assert "unread_user_id" not in stored

    status, again = _call("PATCH", f"/api/notifications/{notification_id}/read")
    assert status == 200
    assert again["read_at"] == body["read_at"]


@pytest.mark.parametrize("raw_id", ["khong-ton-tai", "!!!", "YWJj"])
def test_mark_read_unknown_id_returns_404(aws, raw_id):
    status, body = _call("PATCH", f"/api/notifications/{raw_id}/read")

    assert status == 404
    assert "detail" in body
    assert aws.scan()["Items"] == []


@pytest.mark.parametrize(
    "sk", ["", "2026-11-19T08:01:00Z#" + "x" * 1024], ids=["empty", "too-long"]
)
def test_mark_read_invalid_sort_key_returns_404_without_dynamodb(aws, monkeypatch, sk):
    def fail(*args, **kwargs):
        raise AssertionError("Không được gọi DynamoDB với khóa không hợp lệ")

    monkeypatch.setattr(api, "_set_read", fail)

    assert _call("PATCH", f"/api/notifications/{api.notification_id(sk)}/read")[0] == 404


def test_cannot_mark_notification_of_another_user(aws):
    notification_id = _put(aws, OTHER, 1)

    assert _call("PATCH", f"/api/notifications/{notification_id}/read")[0] == 404
    assert _call("GET", "/api/notifications/unread-count", sub=OTHER)[1] == {"count": 1}


def test_mark_all_read(aws):
    _put(aws, ME, 1)
    _put(aws, ME, 2)
    _put(aws, ME, 3, read=True)
    _put(aws, OTHER, 4)

    assert _call("POST", "/api/notifications/read-all") == (200, {"updated": 2})
    assert _call("GET", "/api/notifications/unread-count")[1] == {"count": 0}
    assert _call("GET", "/api/notifications/unread-count", sub=OTHER)[1] == {"count": 1}
    assert _call("POST", "/api/notifications/read-all") == (200, {"updated": 0})


def test_mark_all_read_is_capped_newest_first(aws, monkeypatch):
    monkeypatch.setattr(api, "MARK_ALL_LIMIT", 2)
    for minute in (1, 2, 3):
        _put(aws, ME, minute)

    assert _call("POST", "/api/notifications/read-all") == (200, {"updated": 2})
    status, body = _call("GET", "/api/notifications", query={"unread_only": "true"})
    assert status == 200
    assert [item["title"] for item in body["items"]] == ["Thông báo 1"]
    assert _call("POST", "/api/notifications/read-all") == (200, {"updated": 1})


def test_dynamodb_error_returns_503(aws, monkeypatch):
    monkeypatch.setenv("NOTIFICATIONS_TABLE", "bang-khong-ton-tai")
    import notifications

    notifications.reset_clients()

    status, body = _call("GET", "/api/notifications")

    assert status == 503
    assert "detail" in body


def test_notification_created_by_consumer_is_listed(aws):
    """Hai Lambda dùng chung định dạng item: thông báo do sqs_consumer ghi đọc được qua API."""
    from sqs_consumer import lambda_handler as consume
    from tests.test_sqs_consumer import status_changed

    event = status_changed()
    consume({"Records": [{"messageId": "1", "body": json.dumps(event)}]}, None)

    _, body = _call("GET", "/api/notifications", sub=event["data"]["candidate_id"])

    [item] = body["items"]
    assert item["type"] == "APPLICATION_STATUS_CHANGED"
    assert item["data"]["note"] == "Mời bạn phỏng vấn lúc 9h sáng thứ Hai."
    assert item["is_read"] is False
