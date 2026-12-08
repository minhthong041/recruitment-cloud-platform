"""Exception handler của DRF (tách riêng khỏi auth.py để tránh import vòng khi DRF nạp settings)."""

from rest_framework import exceptions
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    # Thông điệp 401 tiếng Việt, giống application-service và user-service.
    if isinstance(exc, exceptions.NotAuthenticated):
        exc = exceptions.NotAuthenticated("Chưa đăng nhập.")
    return drf_exception_handler(exc, context)
