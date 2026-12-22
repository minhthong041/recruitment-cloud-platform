"""Đổi trạng thái đăng nhập theo sub, tránh nhầm với tài khoản dùng lại email cũ."""

import logging

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from rest_framework.exceptions import APIException, PermissionDenied

from .models import Role

logger = logging.getLogger(__name__)


class CognitoUnavailable(APIException):
    status_code = 503
    default_detail = "Không xác nhận được trạng thái tài khoản trên Cognito. Hãy thử lại."


def set_active(sub, active):
    pool = settings.COGNITO_USER_POOL_ID
    if not pool:
        raise CognitoUnavailable()
    try:
        client = boto3.client(
            "cognito-idp",
            region_name=pool.split("_", 1)[0],
            config=Config(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 1}),
        )
        target = {"UserPoolId": pool, "Username": str(sub)}
        if active:
            client.admin_enable_user(**target)
            return

        # Vai trò trong user_db có thể chưa cập nhật sau khi đổi nhóm trên Cognito.
        page = client.admin_list_groups_for_user(**target)
        while True:
            if any(group["GroupName"] == Role.ADMIN for group in page["Groups"]):
                raise PermissionDenied("Không thể khóa tài khoản quản trị viên.")
            if not page.get("NextToken"):
                break
            page = client.admin_list_groups_for_user(**target, NextToken=page["NextToken"])
        client.admin_disable_user(**target)
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Lỗi đổi trạng thái Cognito cho %s: %s", sub, type(exc).__name__)
        raise CognitoUnavailable() from exc
