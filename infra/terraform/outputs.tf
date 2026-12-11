output "ecr_repository_urls" {
  description = "URL các ECR repository, dùng trong pipeline deploy"
  value       = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
}

output "network" {
  description = "ID của VPC, subnet và Security Group (module network), dùng cho việc 12 và 13"
  value       = module.network
}

output "database" {
  description = "Bảng DynamoDB và RDS PostgreSQL"
  value       = module.database
}

output "storage" {
  description = "Tên và ARN các bucket S3 (cv, frontend, media)"
  value       = module.storage
}

output "auth" {
  description = "ID của Cognito, điền vào VITE_COGNITO_* và JWT Authorizer"
  value       = module.auth
}

output "compute" {
  description = "ECS cluster, service, ALB internal và log group (module compute)"
  value       = module.compute
}

output "api" {
  description = "API Gateway HTTP API: URL gốc, VPC Link, log group truy cập"
  value       = module.api
}

output "messaging" {
  description = "Hàng đợi sự kiện SQS và DLQ"
  value       = module.messaging
}

output "monitoring" {
  description = "SNS topic và CloudWatch alarm"
  value       = module.monitoring
}

output "cicd" {
  description = "IAM role cho GitHub Actions (OIDC), điền vào Variable AWS_DEPLOY_ROLE_ARN"
  value       = module.cicd
}

output "cdn" {
  description = "CloudFront của web: URL mở web, ID distribution (điền CLOUDFRONT_DISTRIBUTION_ID)"
  value       = module.cdn
}
