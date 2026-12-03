output "ecs_cluster_arn" {
  description = "ARN của ECS cluster"
  value       = aws_ecs_cluster.main.arn
}

output "ecs_cluster_name" {
  description = "Tên ECS cluster"
  value       = aws_ecs_cluster.main.name
}
