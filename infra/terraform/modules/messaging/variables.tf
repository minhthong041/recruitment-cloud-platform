variable "project_name" {
  description = "Tiền tố đặt tên tài nguyên"
  type        = string
}

variable "ses_sender_email" {
  description = "Địa chỉ gửi email thông báo, phải bấm link xác minh của AWS"
  type        = string
}

variable "ses_recipient_emails" {
  description = "Địa chỉ nhận cần xác minh khi SES còn sandbox"
  type        = list(string)
  default     = []
}

variable "notifications_table_name" {
  description = "Tên bảng DynamoDB lưu thông báo"
  type        = string
}

variable "notifications_table_arn" {
  description = "ARN bảng DynamoDB lưu thông báo, dùng cho IAM"
  type        = string
}

variable "frontend_base_url" {
  description = "URL web (CloudFront) để chèn link vào email"
  type        = string
}
