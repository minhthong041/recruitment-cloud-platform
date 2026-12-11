from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Đọc cấu hình từ biến môi trường."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "recommendation-service"
    aws_region: str = "ap-southeast-1"
    dynamodb_endpoint_url: str | None = None  # http://localhost:8000 khi chạy DynamoDB Local
    # Chỉ dùng cho DynamoDB Local. Trên AWS để trống: boto3 tự dùng IAM Task Role.
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    events_table_name: str = "recommendation-events"
    job_service_url: str = "http://job-service:8000"
    user_service_url: str = "http://user-service:8000"
    # Thời gian chờ tối đa (giây) khi gọi Job/User Service; quá thì trả 503 thay vì treo request.
    service_timeout_seconds: float = 3.0
    # Header X-Internal-Token khi gọi /api/users/internal/* và /api/jobs/internal/*: phải giống
    # INTERNAL_API_TOKEN của cả user-service và job-service, lệch thì GET /api/recommendations
    # luôn trả 503 (AWS: cả ba dùng chung một secret trong Secrets Manager).
    internal_api_token: str = ""


settings = Settings()
