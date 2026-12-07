"""Danh tính người gọi, đọc từ header do API Gateway ghi sau khi kiểm tra ID token Cognito.

API Gateway ghi đè `x-user-sub`, `x-user-groups` ở route cần đăng nhập và xóa ở route công khai
(docs/project_overview.md mục E), nên service tin các header này, không giải mã JWT.
`x-user-groups` là các nhóm nối bằng dấu phẩy (claim `groups` do Lambda Pre Token Generation thêm),
không có nhóm thì là `none`. Đọc giống application-service: chấp nhận cả `[candidate employer]`.

Chạy local không có API Gateway: gửi tay header, ví dụ
`-H "x-user-sub: <uuid>" -H "x-user-groups: employer"`.
"""

import re
import uuid
from dataclasses import dataclass

from rest_framework import exceptions
from rest_framework.authentication import BaseAuthentication
from rest_framework.permissions import BasePermission

EMPLOYER = "employer"
CANDIDATE = "candidate"
ROLES = frozenset({EMPLOYER, CANDIDATE})


def parse_groups(raw):
    if not raw:
        return frozenset()
    return frozenset(part for part in re.split(r"[\s,\[\]]+", raw.strip().lower()) if part)


@dataclass(frozen=True)
class Identity:
    sub: uuid.UUID
    groups: frozenset[str]

    # DRF kiểm tra request.user.is_authenticated trong IsAuthenticated.
    is_authenticated = True

    @property
    def role(self):
        """Vai trò khi token có đúng một nhóm candidate hoặc employer, ngược lại None."""
        roles = self.groups & ROLES
        return next(iter(roles)) if len(roles) == 1 else None


class HeaderAuthentication(BaseAuthentication):
    def authenticate(self, request):
        raw_sub = request.headers.get("x-user-sub")
        if not raw_sub:
            # Trên AWS không xảy ra ở route cần đăng nhập (API Gateway đã trả 401).
            return None
        try:
            sub = uuid.UUID(raw_sub)
        except ValueError:
            raise exceptions.AuthenticationFailed("Header x-user-sub không hợp lệ.") from None
        return Identity(sub=sub, groups=parse_groups(request.headers.get("x-user-groups"))), None

    def authenticate_header(self, request):
        # Có giá trị này thì DRF trả 401 (không phải 403) khi chưa đăng nhập.
        return "Bearer"


class IsEmployer(BasePermission):
    """Token phải có đúng một nhóm và đó là `employer`.

    Người có cả hai nhóm bị 403. Post-Confirmation chỉ gán một nhóm nên không gặp trường hợp này
    (application-service thì cho đi tiếp nếu có nhóm cần thiết; user-service cũng 403 như ở đây).
    """

    message = "Chức năng này chỉ dành cho nhà tuyển dụng."

    def has_permission(self, request, view):
        return getattr(request.user, "role", None) == EMPLOYER
