"""Django settings cho user-service.

Mọi cấu hình nhạy cảm đọc từ biến môi trường (trên AWS lấy từ Secrets Manager / SSM).
Khi chạy trực tiếp trên máy, giá trị được nạp từ file .env (xem .env.example).
Nếu không có DB_HOST thì dùng SQLite để chạy test/CI nhanh.
"""

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Nạp .env khi chạy trực tiếp trên máy; biến môi trường thật (docker compose, ECS) được ưu tiên.
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-insecure-key-change-me")
DEBUG = os.environ.get("DJANGO_DEBUG", "true").lower() == "true"
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "*").split(",")

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "corsheaders",
    "users",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

if os.environ.get("DB_HOST"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "HOST": os.environ["DB_HOST"],
            "PORT": os.environ.get("DB_PORT", "5432"),
            "NAME": os.environ.get("DB_NAME", "user_db"),
            "USER": os.environ.get("DB_USER", "postgres"),
            "PASSWORD": os.environ.get("DB_PASSWORD", ""),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

LANGUAGE_CODE = "vi"
TIME_ZONE = "Asia/Ho_Chi_Minh"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    # JWT do Cognito Authorizer trên API Gateway kiểm tra; service đọc danh tính từ header x-user-*.
    "DEFAULT_AUTHENTICATION_CLASSES": ["users.auth.HeaderAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "users.exceptions.exception_handler",
}

# Job Service (tên kỹ năng). Mặc định là tên ECS Service Connect, giống application-service.
JOB_SERVICE_URL = os.environ.get("JOB_SERVICE_URL", "http://job-service:8000")
JOB_SERVICE_TIMEOUT = float(os.environ.get("JOB_SERVICE_TIMEOUT", "3"))

# Application Service: nhà tuyển dụng chỉ xem hồ sơ ứng viên đã nộp vào tin của mình.
APPLICATION_SERVICE_URL = os.environ.get(
    "APPLICATION_SERVICE_URL", "http://application-service:8000"
)
APPLICATION_SERVICE_TIMEOUT = float(os.environ.get("APPLICATION_SERVICE_TIMEOUT", "3"))

# Bí mật dùng chung cho /api/users/internal/* (header X-Internal-Token).
# Để trống thì API nội bộ luôn trả 403.
INTERNAL_API_TOKEN = os.environ.get("INTERNAL_API_TOKEN", "")
COGNITO_USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID", "")

CORS_ALLOWED_ORIGINS = [
    o for o in os.environ.get("CORS_ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o
]
