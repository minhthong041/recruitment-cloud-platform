"""Pre Sign-up: từ chối đăng ký khi custom:role thiếu hoặc không phải candidate/employer.

custom:role không sửa được sau khi đăng ký (mutable = false), nên tài khoản sai vai trò sẽ kẹt mãi:
chặn ngay từ đầu. Lỗi raise ra được Cognito trả về client dạng
"PreSignUp failed with error <message>." (UserLambdaValidationException).
"""

from roles import ROLE_ATTRIBUTE, VALID_ROLES

INVALID_ROLE_MESSAGE = "Vai trò không hợp lệ, chọn candidate hoặc employer."


class InvalidRoleError(Exception):
    pass


def handler(event, context):
    attributes = event.get("request", {}).get("userAttributes") or {}
    if attributes.get(ROLE_ATTRIBUTE) not in VALID_ROLES:
        raise InvalidRoleError(INVALID_ROLE_MESSAGE)
    # Không tự xác nhận tài khoản hay email: người dùng vẫn phải nhập mã gửi qua email.
    return event
