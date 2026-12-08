variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
}

variable "cors_allowed_origins" {
  description = "Origin được upload thẳng lên bucket cv, media bằng Pre-signed POST (domain CloudFront của web, Vite dev)"
  type        = list(string)
}
