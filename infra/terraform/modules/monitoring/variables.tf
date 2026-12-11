variable "project_name" {
  description = "Tiền tố đặt tên cho tài nguyên"
  type        = string
}

variable "alert_emails" {
  description = "Email nhận cảnh báo. Mỗi người phải bấm link xác nhận AWS gửi sau lần apply đầu"
  type        = list(string)
}

variable "api_id" {
  description = "ID của API Gateway HTTP API"
  type        = string
}

variable "ecs_cluster_name" {
  description = "Tên ECS cluster"
  type        = string
}

variable "ecs_service_names" {
  description = "Tên các ECS service cần theo dõi CPU"
  type        = list(string)
}

variable "rds_instance_identifier" {
  description = "Tên (DB identifier) của RDS instance hiển thị trên dashboard"
  type        = string
}

variable "dlq_name" {
  description = "Tên dead-letter queue của hàng đợi sự kiện hồ sơ"
  type        = string
}

variable "queue_name" {
  description = "Tên hàng đợi sự kiện hồ sơ"
  type        = string
}

variable "lambda_function_names" {
  description = "Tên các Lambda thông báo hiển thị trên dashboard"
  type        = list(string)
}
