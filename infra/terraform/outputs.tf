output "ecr_repository_urls" {
  description = "URL các ECR repository, dùng trong pipeline deploy"
  value       = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
}
