"""Vai trò hợp lệ, trùng tên group Cognito (modules/auth) và claim custom:role."""

ROLE_ATTRIBUTE = "custom:role"
VALID_ROLES = frozenset({"candidate", "employer"})
