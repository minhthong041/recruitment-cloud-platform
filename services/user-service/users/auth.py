"""Danh tính người gọi, đọc từ header do API Gateway ghi sau khi kiểm tra ID token Cognito.

API Gateway ghi đè `x-user-sub`, `x-user-email`, `x-user-groups` ở route cần đăng nhập và xóa ở
route công khai (docs/project_overview.md mục E), nên service tin các header này, không giải mã JWT.
`x-user-groups` là các nhóm nối bằng dấu phẩy (claim `groups` do Lambda Pre Token Generation thêm),
không có nhóm thì là `none`. Đọc giống application-service: chấp nhận cả `[candidate employer]`.

Chạy local không có API Gateway: gửi tay header, ví dụ
`-H "x-user-sub: <uuid>" -H "x-user-email: an@example.com" -H "x-user-groups: candidate"`.
"""

import hmac
import re
import uuid
from dataclasses import dataclass

from django.conf import settings
from rest_framework import exceptions
from rest_framework.authentication import BaseAuthentication
from rest_framework.permissions import BasePermission

from .models import Role

ROLES = frozenset({Role.CANDIDATE, Role.EMPLOYER, Role.ADMIN})
ROLE_LABELS = {
    Role.CANDIDATE: "ứng viên",
    Role.EMPLOYER: "nhà tuyển dụng",
    Role.ADMIN: "quản trị viên",
}


def parse_groups(raw):
    if not raw:
        return frozenset()
    return frozenset(part for part in re.split(r"[\s,\[\]]+", raw.strip().lower()) if part)


@dataclass(frozen=True)
class Identity:
    sub: uuid.UUID
    email: str | None
    groups: frozenset[str]

    # DRF kiểm tra request.user.is_authenticated trong IsAuthenticated.
    is_authenticated = True

    @property
    def role(self):
        """Vai trò khi token có đúng một nhóm trong ROLES, ngược lại None."""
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
        email = (request.headers.get("x-user-email") or "").strip().lower() or None
        groups = parse_groups(request.headers.get("x-user-groups"))
        return Identity(sub=sub, email=email, groups=groups), None

    def authenticate_header(self, request):
        # Có giá trị này thì DRF trả 401 (không phải 403) khi chưa đăng nhập.
        return "Bearer"


def current_role(request):
    return getattr(request.user, "role", None)


class HasRole(BasePermission):
    """Token phải có đúng một nhóm candidate, employer hoặc admin.

    Người có từ hai nhóm trở lên bị 403. Post-Confirmation chỉ gán một nhóm nên không gặp
    trường hợp này (application-service thì cho đi tiếp nếu có nhóm cần thiết).
    """

    message = "Tài khoản chưa được gán đúng một vai trò."

    def has_permission(self, request, view):
        return current_role(request) is not None


class IsCandidateOrEmployer(BasePermission):
    """Như HasRole nhưng không cho quản trị viên: dữ liệu cá nhân của ứng viên, nhà tuyển dụng."""

    message = "Chức năng này chỉ dành cho ứng viên hoặc nhà tuyển dụng."

    def has_permission(self, request, view):
        return current_role(request) in (Role.CANDIDATE, Role.EMPLOYER)


class _RolePermission(BasePermission):
    role = None

    @property
    def message(self):
        return f"Chức năng này chỉ dành cho {ROLE_LABELS[self.role]}."

    def has_permission(self, request, view):
        return current_role(request) == self.role


class IsCandidate(_RolePermission):
    role = Role.CANDIDATE


class IsEmployer(_RolePermission):
    role = Role.EMPLOYER


class IsAdmin(_RolePermission):
    role = Role.ADMIN


class HasInternalToken(BasePermission):
    """API /internal/*: header X-Internal-Token phải khớp INTERNAL_API_TOKEN.

    So sánh bằng hmac.compare_digest (hằng thời gian).

    Chưa cấu hình INTERNAL_API_TOKEN thì từ chối mọi request (không mở API nội bộ do quên cấu hình).
    View dùng `authentication_classes = []` nên DRF trả 403, không phải 401.
    """

    message = "Thiếu hoặc sai header X-Internal-Token."

    def has_permission(self, request, view):
        expected = settings.INTERNAL_API_TOKEN
        given = request.headers.get("x-internal-token") or ""
        return bool(expected) and hmac.compare_digest(given.encode(), expected.encode())
