"""Post-Confirmation: thêm người dùng vừa xác nhận đăng ký vào group theo custom:role.

- Chỉ chạy khi triggerSource = PostConfirmation_ConfirmSignUp; quên mật khẩu
  (PostConfirmation_ConfirmForgotPassword) cũng gọi trigger này nhưng không làm gì.
- Idempotent: AdminAddUserToGroup với người đã ở trong group vẫn thành công, gọi lại không sao.
- Không ghi database: bản ghi user_db do User Service tạo ở lần gọi GET /api/users/me đầu tiên.
"""

import logging

import boto3

from roles import ROLE_ATTRIBUTE, VALID_ROLES

logger = logging.getLogger()
logger.setLevel(logging.INFO)

CONFIRM_SIGN_UP = "PostConfirmation_ConfirmSignUp"

_client = None


def get_client():
    # Tạo lúc cần để import module (và test) không đòi cấu hình AWS; Lambda có sẵn AWS_REGION.
    global _client
    if _client is None:
        _client = boto3.client("cognito-idp")
    return _client


def handler(event, context):
    if event.get("triggerSource") != CONFIRM_SIGN_UP:
        return event

    role = (event.get("request", {}).get("userAttributes") or {}).get(ROLE_ATTRIBUTE)
    if role not in VALID_ROLES:
        # Pre Sign-up đã chặn, tới đây là cấu hình sai: báo lỗi để thấy trong CloudWatch.
        # Thông điệp cố định vì Cognito trả nó về client.
        raise ValueError("custom:role không hợp lệ")

    get_client().admin_add_user_to_group(
        UserPoolId=event["userPoolId"],
        Username=event["userName"],
        GroupName=role,
    )
    logger.info("Đã thêm %s vào group %s", event["userName"], role)
    return event
