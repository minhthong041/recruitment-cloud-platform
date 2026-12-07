output "user_pool_id" {
  description = "Điền vào VITE_COGNITO_USER_POOL_ID"
  value       = aws_cognito_user_pool.main.id
}

output "user_pool_arn" {
  description = "ARN User Pool (IAM của Lambda Post-Confirmation dùng trong module, xem lambda.tf)"
  value       = aws_cognito_user_pool.main.arn
}

output "app_client_id" {
  description = "Điền vào VITE_COGNITO_CLIENT_ID; cũng là audience (aud) của JWT Authorizer"
  value       = aws_cognito_user_pool_client.frontend.id
}

output "issuer_url" {
  description = "Issuer của JWT Authorizer trên API Gateway (Đợt 2)"
  value       = "https://${aws_cognito_user_pool.main.endpoint}"
}

output "region" {
  description = "Điền vào VITE_AWS_REGION"
  value       = data.aws_region.current.region
}
