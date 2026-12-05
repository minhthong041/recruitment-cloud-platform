variable "aws_region" {
  description = "Region triển khai: ap-southeast-1 (Singapore) gần Việt Nam nên độ trễ thấp; us-east-1 rẻ hơn khoảng 10–20%"
  type        = string
  default     = "ap-southeast-1"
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

variable "budget_alert_emails" {
  description = "Danh sách email nhận cảnh báo chi phí (nên gồm cả 3 thành viên)"
  type        = list(string)

  validation {
    condition     = length(var.budget_alert_emails) > 0
    error_message = "Cần ít nhất một email nhận cảnh báo chi phí."
  }
}

variable "services" {
  description = "Các service chạy trên ECS Fargate"
  type        = list(string)
  default     = ["user-service", "job-service", "application-service", "recommendation-service"]
}

variable "vpc_cidr" {
  description = "Dải địa chỉ IPv4 của VPC (dạng /16)"
  type        = string
  default     = "10.0.0.0/16"
}

variable "service_desired_count" {
  description = "Số task mỗi ECS service; đặt 0 khi không làm việc để tiết kiệm (ALB vẫn tính phí)"
  type        = number
  default     = 1
}

variable "github_repository" {
  description = "Repo GitHub được deploy lên AWS qua OIDC, dạng owner/repo"
  type        = string
  default     = "minhthong041/recruitment-cloud-platform"
}
