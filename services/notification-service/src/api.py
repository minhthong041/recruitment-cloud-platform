"""Lambda phía sau API Gateway: đọc / đánh dấu đã đọc thông báo in-app.

Route dự kiến:
  GET   /api/notifications            -> danh sách thông báo của người dùng hiện tại
  PATCH /api/notifications/{id}/read  -> đánh dấu đã đọc
"""

import json


def lambda_handler(event, context):
    # TODO (Đợt 3): lấy user id từ requestContext.authorizer.jwt.claims.sub
    # rồi truy vấn bảng DynamoDB thông báo.
    return {
        "statusCode": 200,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps({"items": []}),
    }
