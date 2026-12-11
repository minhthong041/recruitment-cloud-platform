variable "project_name" {
  description = "Tiền tố đặt tên tài nguyên"
  type        = string
}

variable "private_subnet_ids" {
  description = "Subnet private đặt VPC Link (cùng subnet với ALB internal)"
  type        = list(string)
}

variable "vpc_link_security_group_id" {
  description = "SG của VPC Link, chỉ được đi ra ALB cổng 80"
  type        = string
}

variable "alb_listener_arn" {
  description = "Listener của ALB internal mà VPC Link chuyển request tới"
  type        = string
}

variable "api_paths" {
  description = "Tên đường dẫn của từng service, tạo route /api/<tên> và /api/<tên>/{proxy+}"
  type        = set(string)
}

variable "notification_lambda_invoke_arn" {
  description = "Invoke ARN của Lambda api thuộc Notification Service"
  type        = string
}

variable "notification_lambda_name" {
  description = "Tên Lambda api thuộc Notification Service, dùng cấp quyền gọi"
  type        = string
}

variable "throttling_rate_limit" {
  description = "Số request/giây trung bình cho phép trên toàn API"
  type        = number
  default     = 20
}

variable "throttling_burst_limit" {
  description = "Số request tối đa trong một đợt tăng đột biến"
  type        = number
  default     = 50
}

variable "jwt_issuer" {
  description = "Issuer của Cognito User Pool (https://cognito-idp.<region>.amazonaws.com/<pool id>)"
  type        = string
}

variable "jwt_audience" {
  description = "App client id của frontend: ID token có aud bằng giá trị này"
  type        = string
}
