variable "user_pool_id" {
  type = string
}

variable "user_pool_arn" {
  type = string
}

variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
}

variable "vpc_id" {
  description = "VPC chứa ALB và target group"
  type        = string
}

variable "private_subnet_ids" {
  description = "Subnet private cho ALB internal"
  type        = list(string)
}

variable "public_subnet_ids" {
  description = "Subnet public cho Fargate task (có public IP, không cần NAT Gateway)"
  type        = list(string)
}

variable "alb_security_group_id" {
  description = "SG của ALB: nhận 80 từ VPC Link, ra ECS:8000"
  type        = string
}

variable "ecs_security_group_id" {
  description = "SG của ECS: nhận 8000 từ ALB, ra RDS:5432 và HTTPS"
  type        = string
}

variable "ecr_repository_urls" {
  description = "URL ECR theo tên service (user-service, job-service, ...)"
  type        = map(string)
}

variable "db_secret_arns" {
  description = "ARN secret PostgreSQL theo service (user, job, application) từ module database"
  type        = map(string)
}

variable "db_port" {
  description = "Cổng PostgreSQL"
  type        = number
}

variable "events_table_name" {
  description = "Tên bảng DynamoDB recommendation-events"
  type        = string
}

variable "events_table_arn" {
  description = "ARN bảng DynamoDB recommendation-events, cấp quyền cho task role của recommendation-service"
  type        = string
}

variable "cv_bucket_name" {
  description = "Bucket private chứa CV, điền vào CV_BUCKET_NAME của application-service"
  type        = string
}

variable "media_bucket_name" {
  description = "Bucket ảnh avatar/logo, điền vào MEDIA_BUCKET_NAME của application-service"
  type        = string
}

variable "cv_bucket_arn" {
  description = "ARN bucket CV, cấp quyền S3 cho task role của application-service"
  type        = string
}

variable "media_bucket_arn" {
  description = "ARN bucket ảnh, cấp quyền S3 cho task role của application-service"
  type        = string
}

variable "services_enabled" {
  description = "false thì mọi service về 0 task"
  type        = bool
}

variable "autoscaling_min_capacity" {
  description = "Số task tối thiểu mỗi service khi đang bật"
  type        = number
}

variable "autoscaling_max_capacity" {
  description = "Số task tối đa của service có Auto Scaling"
  type        = number
}

variable "autoscaling_cpu_target" {
  description = "CPU trung bình (%) mà Auto Scaling giữ"
  type        = number
  default     = 60
}

variable "enable_execute_command" {
  description = "Bật ECS Exec (aws ecs execute-command) để mở shell trong container khi kiểm tra, gỡ lỗi"
  type        = bool
  default     = false
}

variable "media_base_url" {
  description = "URL gốc xem ảnh qua CloudFront (https://<domain>/media), điền vào MEDIA_BASE_URL của application-service"
  type        = string
}

variable "events_queue_url" {
  description = "URL hàng đợi SQS nhận sự kiện hồ sơ, application-service đọc ở SQS_QUEUE_URL"
  type        = string
}

variable "events_queue_arn" {
  description = "ARN hàng đợi SQS nhận sự kiện hồ sơ, dùng cho IAM"
  type        = string
}
