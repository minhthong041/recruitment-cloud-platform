output "deploy_role_arn" {
  description = "Điền vào Variable AWS_DEPLOY_ROLE_ARN của GitHub"
  value       = aws_iam_role.github_deploy.arn
}

output "oidc_provider_arn" {
  description = "OIDC provider của GitHub Actions"
  value       = aws_iam_openid_connect_provider.github.arn
}
