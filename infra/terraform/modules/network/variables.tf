variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
}

variable "vpc_cidr" {
  description = "Dải địa chỉ IPv4 của VPC (dạng /16; mỗi subnet lấy một /24)"
  type        = string

  validation {
    # cidrhost(..., 0) trả về địa chỉ mạng; bằng phần trước "/" nghĩa là không có host bit (loại 10.0.0.1/16).
    condition = (
      can(cidrnetmask(var.vpc_cidr))
      && endswith(var.vpc_cidr, "/16")
      && try(cidrhost(var.vpc_cidr, 0) == split("/", var.vpc_cidr)[0], false)
    )
    error_message = "vpc_cidr phải là địa chỉ mạng IPv4 dạng /16 (không có host bit), ví dụ 10.0.0.0/16."
  }
}
