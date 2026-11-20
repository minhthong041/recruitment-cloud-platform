variable "aws_region" {
  description = "Region triển khai (AWS Academy Learner Lab thường chỉ cho us-east-1 / us-west-2)"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
  default     = "recruitment"
}

variable "budget_limit_usd" {
  description = "Ngưỡng cảnh báo chi phí hằng tháng (USD)"
  type        = number
  default     = 20
}

variable "budget_alert_email" {
  description = "Email nhận cảnh báo chi phí"
  type        = string
}

variable "services" {
  description = "Các service chạy trên ECS Fargate"
  type        = list(string)
  default     = ["user-service", "job-service", "application-service", "recommendation-service"]
}
