output "distribution_id" {
  description = "ID distribution, điền vào Variable CLOUDFRONT_DISTRIBUTION_ID của repo"
  value       = aws_cloudfront_distribution.main.id
}

output "distribution_arn" {
  description = "ARN distribution, dùng cấp quyền xóa cache cho role deploy"
  value       = aws_cloudfront_distribution.main.arn
}

output "distribution_domain_name" {
  description = "Domain *.cloudfront.net của web"
  value       = aws_cloudfront_distribution.main.domain_name
}

output "frontend_url" {
  description = "URL mở web: tên miền riêng nếu có, không thì domain *.cloudfront.net"
  value       = local.custom_domain ? "https://${var.domain_name}" : "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "web_origins" {
  description = "Mọi origin mở được web (tên miền riêng, www, *.cloudfront.net), dùng cho CORS của bucket upload"
  value = concat(
    [for d in local.aliases : "https://${d}"],
    ["https://${aws_cloudfront_distribution.main.domain_name}"],
  )
}

output "name_servers" {
  description = "Nameserver Route 53 cần khai báo ở nhà đăng ký tên miền (rỗng nếu không dùng tên miền riêng)"
  value       = local.custom_domain ? aws_route53_zone.main[0].name_servers : []
}

output "media_base_url" {
  description = "URL gốc xem ảnh avatar, logo (<media_base_url>/<key>), điền vào MEDIA_BASE_URL của application-service"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}/media"
}
