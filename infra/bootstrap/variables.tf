variable "aws_region" {
  description = "Region đặt bucket state; phải trùng region của infra/terraform"
  type        = string
  default     = "ap-southeast-1"
}

variable "project_name" {
  description = "Tiền tố tên bucket"
  type        = string
  default     = "recruitment"
}
