output "api_id" {
  description = "ID của HTTP API (Đợt 2 gắn JWT Authorizer)"
  value       = aws_apigatewayv2_api.main.id
}

output "api_endpoint" {
  description = "URL gốc của API, điền vào VITE_API_BASE_URL của frontend"
  value       = aws_apigatewayv2_api.main.api_endpoint
}

output "execution_arn" {
  description = "Execution ARN của API, dùng khi cấp quyền gọi Lambda"
  value       = aws_apigatewayv2_api.main.execution_arn
}

output "vpc_link_id" {
  description = "ID của VPC Link tới ALB internal"
  value       = aws_apigatewayv2_vpc_link.main.id
}

output "access_log_group_name" {
  description = "CloudWatch log group chứa access log của API"
  value       = aws_cloudwatch_log_group.access.name
}
