variable "project_name" {
  description = "Tiền tố đặt tên tài nguyên"
  type        = string
}

variable "github_repository" {
  description = "Repo GitHub được phép assume role, dạng owner/repo"
  type        = string
}

variable "github_oidc_sub_prefix" {
  description = "Tiền tố claim sub của token OIDC: repo:<owner>@<owner_id>/<repo>@<repo_id> khi bật immutable subject, repo:<owner>/<repo> nếu không"
  type        = string
}

variable "github_environment" {
  description = "GitHub Environment mà job deploy khai báo (environment: ...); chỉ job thuộc environment này được assume role"
  type        = string
  default     = "aws"
}

variable "ecr_repository_arns" {
  description = "ECR repository mà workflow được push image"
  type        = list(string)
}

variable "ecs_cluster_arn" {
  description = "ECS cluster chạy các service"
  type        = string
}

variable "ecs_service_arns" {
  description = "ECS service mà workflow được cập nhật"
  type        = list(string)
}

variable "task_definition_families" {
  description = "Family task definition mà workflow được chạy task migrate"
  type        = list(string)
}

variable "pass_role_arns" {
  description = "Execution role và task role mà task definition mới được gắn (iam:PassRole)"
  type        = list(string)
}

variable "log_group_arns" {
  description = "Log group của service, để workflow in log task migrate"
  type        = list(string)
}

variable "rds_instance_arn" {
  description = "RDS instance mà workflow kiểm tra trạng thái trước khi chạy migrate"
  type        = string
}

variable "frontend_bucket_arn" {
  description = "ARN bucket frontend, workflow deploy-frontend đồng bộ bản build lên đây"
  type        = string
}

variable "cloudfront_distribution_arn" {
  description = "ARN CloudFront của web, workflow deploy-frontend xóa cache sau khi đồng bộ"
  type        = string
}

variable "lambda_function_arns" {
  description = "Lambda mà workflow deploy-lambda được cập nhật code"
  type        = list(string)
}
