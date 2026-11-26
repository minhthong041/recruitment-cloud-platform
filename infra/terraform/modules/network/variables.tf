variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
}

variable "vpc_cidr" {
  description = "Dải địa chỉ IPv4 của VPC (dạng /16; mỗi subnet lấy một /24)"
  type        = string

  validation {
    condition     = can(cidrnetmask(var.vpc_cidr)) && endswith(var.vpc_cidr, "/16")
    error_message = "vpc_cidr phải là dải IPv4 hợp lệ dạng /16, ví dụ 10.0.0.0/16."
  }
}
