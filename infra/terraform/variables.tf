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
  description = "Danh sách email nhận cảnh báo chi phí và cảnh báo CloudWatch (nên gồm cả 3 thành viên)"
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

variable "services_enabled" {
  description = "Bật các ECS service. Đặt false khi nghỉ: mọi service về 0 task (ALB vẫn tính phí)"
  type        = bool
  default     = true
}

variable "autoscaling_min_capacity" {
  description = "Số task tối thiểu mỗi service khi đang bật"
  type        = number
  default     = 1

  validation {
    condition     = var.autoscaling_min_capacity >= 1 && var.autoscaling_min_capacity <= 2
    error_message = "autoscaling_min_capacity phải từ 1 đến 2. Muốn tắt service thì đặt services_enabled = false."
  }
}

variable "autoscaling_max_capacity" {
  description = "Số task tối đa của job-service và application-service khi có tải"
  type        = number
  default     = 3

  validation {
    condition     = var.autoscaling_max_capacity >= var.autoscaling_min_capacity && var.autoscaling_max_capacity <= 3
    error_message = "autoscaling_max_capacity phải từ autoscaling_min_capacity đến 3 để giữ chi phí và số kết nối RDS."
  }
}

variable "api_rate_limit" {
  description = "Số request/giây tối đa trên toàn API Gateway (đỉnh gấp 2,5 lần). Chỉ nâng tạm khi load test"
  type        = number
  default     = 20

  validation {
    condition     = var.api_rate_limit >= 20 && var.api_rate_limit <= 200
    error_message = "api_rate_limit phải từ 20 đến 200 để tránh bị gọi dồn làm tăng chi phí."
  }
}

variable "enable_ecs_exec" {
  description = "Bật ECS Exec cho 4 service để mở shell trong container (kiểm tra gọi nội bộ, gỡ lỗi). Tắt khi không dùng"
  type        = bool
  default     = false
}

variable "github_repository" {
  description = "Repo GitHub được deploy lên AWS qua OIDC, dạng owner/repo"
  type        = string
  default     = "minhthong041/recruitment-cloud-platform"
}

variable "github_oidc_sub_prefix" {
  description = <<-EOT
    Tiền tố claim "sub" trong token OIDC của repo. Repo bật immutable subject nên có kèm ID owner/repo.
    Lấy bằng: gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
  EOT
  type        = string
  default     = "repo:minhthong041@167119636/recruitment-cloud-platform@1465330234"
}

variable "ses_sender_email" {
  description = "Gmail của nhóm dùng để gửi email thông báo. Viết chữ thường"
  type        = string

  validation {
    condition     = can(regex("^[^@\\sA-Z]+@[^@\\sA-Z]+\\.[^@\\sA-Z]+$", var.ses_sender_email))
    error_message = "ses_sender_email phải là địa chỉ email viết chữ thường."
  }
}

variable "ses_recipient_emails" {
  description = "Email nhận thông báo khi demo. SES còn sandbox nên chỉ gửi được tới địa chỉ đã xác minh"
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for e in var.ses_recipient_emails : can(regex("^[^@\\sA-Z]+@[^@\\sA-Z]+\\.[^@\\sA-Z]+$", e))])
    error_message = "Mỗi địa chỉ trong ses_recipient_emails phải là email viết chữ thường."
  }
}

variable "domain_name" {
  # Mặc định là tên miền của nhóm: state dùng chung, nên ai apply bằng tfvars thiếu dòng này cũng không xóa mất
  # hosted zone (tạo lại thì Route 53 cấp bộ nameserver khác, phải khai báo lại ở nhà đăng ký).
  description = "Tên miền riêng của web, kèm www. Đặt \"\" để chỉ dùng domain *.cloudfront.net. Xem infra/README.md, mục \"Tên miền riêng\""
  type        = string
  default     = "jobstream.cv"
}
