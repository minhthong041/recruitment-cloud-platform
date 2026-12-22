"""Danh tính người gọi, đọc từ header do API Gateway ghi sau khi kiểm tra ID token.

API Gateway ghi đè `x-user-sub`, `x-user-groups` ở route cần đăng nhập và xóa ở route công khai
(docs/project_overview.md mục E), nên service tin các header này và không tự giải mã JWT.
Chạy local không có API Gateway: gửi tay header, ví dụ
`-H "x-user-sub: <uuid>" -H "x-user-groups: candidate"`.
"""

import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status

CANDIDATE = "candidate"
EMPLOYER = "employer"
ADMIN = "admin"

GROUP_LABELS = {CANDIDATE: "ứng viên", EMPLOYER: "nhà tuyển dụng", ADMIN: "quản trị viên"}


@dataclass(frozen=True)
class CurrentUser:
    sub: uuid.UUID
    groups: frozenset[str]


def parse_groups(raw: str | None) -> frozenset[str]:
    """Đọc được cả `candidate`, `candidate,employer` và `[candidate employer]`."""
    if not raw:
        return frozenset()
    return frozenset(part for part in re.split(r"[\s,\[\]]+", raw.strip().lower()) if part)


async def get_current_user(
    x_user_sub: Annotated[str | None, Header()] = None,
    x_user_groups: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    try:
        sub = uuid.UUID(x_user_sub)
    except (TypeError, ValueError):
        # Trên AWS không xảy ra (API Gateway đã trả 401); local thì do quên gửi header.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Chưa đăng nhập.") from None
    return CurrentUser(sub=sub, groups=parse_groups(x_user_groups))


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]


def require_group(group: str) -> Callable:
    """Dependency chỉ cho người thuộc `group` đi tiếp, người khác nhận 403."""

    async def dependency(user: CurrentUserDep) -> CurrentUser:
        ensure_group(user, group)
        return user

    return dependency


def ensure_group(user: CurrentUser, group: str) -> None:
    if group not in user.groups:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"Chức năng này chỉ dành cho {GROUP_LABELS[group]}."
        )
