output "ecs_cluster_arn" {
  description = "ARN của ECS cluster"
  value       = aws_ecs_cluster.main.arn
}

output "ecs_cluster_name" {
  description = "Tên ECS cluster, điền vào biến ECS_CLUSTER của workflow deploy"
  value       = aws_ecs_cluster.main.name
}

output "ecs_service_names" {
  description = "Tên các ECS service"
  value       = [for s in aws_ecs_service.service : s.name]
}

output "alb_listener_arn" {
  description = "Listener của ALB internal, dùng làm đích tích hợp của API Gateway (VPC Link)"
  value       = aws_lb_listener.http.arn
}

output "alb_dns_name" {
  description = "DNS nội bộ của ALB (chỉ truy cập được trong VPC)"
  value       = aws_lb.main.dns_name
}

output "log_group_names" {
  description = "CloudWatch log group của từng service"
  value       = { for k, g in aws_cloudwatch_log_group.service : "${k}-service" => g.name }
}

output "api_paths" {
  description = "Tên đường dẫn /api/<tên> của các service sau ALB, để API Gateway tạo route"
  value       = [for s in local.services : s.path]
}

output "ecs_service_arns" {
  description = "ARN của từng ECS service, để cấp quyền deploy"
  value       = { for k, s in aws_ecs_service.service : "${k}-service" => s.id }
}

output "task_definition_families" {
  description = "Family task definition của từng service"
  value       = { for k, t in aws_ecs_task_definition.service : "${k}-service" => t.family }
}

output "execution_role_arn" {
  description = "Execution role dùng chung của các service"
  value       = aws_iam_role.execution.arn
}

output "task_role_arns" {
  description = "Task role của từng service"
  value       = { for k, r in aws_iam_role.task : "${k}-service" => r.arn }
}

output "log_group_arns" {
  description = "ARN log group của từng service"
  value       = { for k, g in aws_cloudwatch_log_group.service : "${k}-service" => g.arn }
}

output "internal_api_token_secret_name" {
  description = "Tên secret INTERNAL_API_TOKEN (đọc giá trị bằng aws secretsmanager get-secret-value khi cần thử API nội bộ)"
  value       = aws_secretsmanager_secret.internal_api_token.name
}

output "service_connect_namespace" {
  description = "Namespace Cloud Map của ECS Service Connect"
  value       = aws_service_discovery_http_namespace.main.name
}
