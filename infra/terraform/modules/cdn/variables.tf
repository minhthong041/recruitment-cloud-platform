variable "project_name" {
  description = "Tiền tố đặt tên tài nguyên"
  type        = string
}

variable "frontend_bucket_name" {
  description = "Tên bucket chứa bản build React"
  type        = string
}

variable "frontend_bucket_arn" {
  description = "ARN bucket frontend, dùng trong bucket policy"
  type        = string
}

variable "frontend_bucket_regional_domain_name" {
  description = "Domain theo region của bucket frontend (origin của CloudFront)"
  type        = string
}

variable "api_endpoint" {
  description = "URL gốc của API Gateway, dạng https://<id>.execute-api.<region>.amazonaws.com"
  type        = string
}

variable "media_bucket_name" {
  description = "Tên bucket ảnh avatar, logo"
  type        = string
}

variable "media_bucket_arn" {
  description = "ARN bucket ảnh, dùng trong bucket policy"
  type        = string
}

variable "media_bucket_regional_domain_name" {
  description = "Domain theo region của bucket ảnh (origin của /media/*)"
  type        = string
}

variable "domain_name" {
  description = "Tên miền riêng của web, ví dụ jobstream.cv (kèm www). Để trống thì chỉ dùng domain *.cloudfront.net"
  type        = string
  default     = ""
}
