output "ecr_repository_urls" {
  description = "URL các ECR repository, dùng trong pipeline deploy"
  value       = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
}

output "network" {
  description = "ID của VPC, subnet và Security Group (module network), dùng cho việc 12 và 13"
  value       = module.network
}

output "database" {
  description = "Tên và ARN bảng DynamoDB (sau này thêm RDS)"
  value       = module.database
}

output "storage" {
  description = "Tên và ARN các bucket S3 (cv, frontend, media)"
  value       = module.storage
}
