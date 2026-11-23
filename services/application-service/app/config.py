from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Đọc cấu hình từ biến môi trường (trên AWS lấy từ Secrets Manager / SSM)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "application-service"
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/application_db"
    aws_region: str = "ap-southeast-1"
    sqs_queue_url: str = ""  # Hàng đợi sự kiện nộp hồ sơ (Đợt 3)
    cv_bucket_name: str = ""  # Bucket S3 chứa CV, dùng cho Pre-signed URL (Đợt 2)
    job_service_url: str = "http://job-service:8000"  # Gọi nội bộ qua ECS Service Connect


settings = Settings()
