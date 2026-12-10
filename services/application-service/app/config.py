from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Đọc cấu hình từ biến môi trường (trên AWS lấy từ Secrets Manager / SSM)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "application-service"
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/application_db"
    aws_region: str = "ap-southeast-1"
    sqs_queue_url: str = ""  # Hàng đợi sự kiện hồ sơ (app/events.py); trống thì không gửi
    cv_bucket_name: str = ""  # Bucket S3 private chứa CV, dùng cho Pre-signed URL (Đợt 2)
    # Bucket ảnh avatar/logo (chỉ CloudFront đọc); media_base_url là domain CloudFront của nó.
    media_bucket_name: str = ""
    media_base_url: str = ""
    job_service_url: str = "http://job-service:8000"  # Gọi nội bộ qua ECS Service Connect
    user_service_url: str = "http://user-service:8000"
    # Thời gian chờ tối đa (giây) khi gọi Job/User Service; quá thì trả 503 thay vì treo request.
    service_timeout_seconds: float = 3.0
    # Header X-Internal-Token khi gọi /api/users/internal/* (AWS: lấy từ Secrets Manager).
    internal_api_token: str = ""


settings = Settings()
