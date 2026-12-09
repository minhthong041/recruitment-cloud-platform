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
  description = "URL mở web"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "media_base_url" {
  description = "URL gốc xem ảnh avatar, logo (<media_base_url>/<key>), điền vào MEDIA_BASE_URL của application-service"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}/media"
}
