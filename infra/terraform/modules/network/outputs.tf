output "alb_security_group_id" {
  description = "SG của ALB internal"
  value       = aws_security_group.alb.id
}

output "ecs_security_group_id" {
  description = "SG của các service ECS Fargate"
  value       = aws_security_group.ecs.id
}

output "private_subnet_ids" {
  description = "Subnet private (ALB internal, VPC Link, RDS)"
  value       = [for az in local.azs : aws_subnet.private[az].id]
}

output "public_subnet_ids" {
  description = "Subnet public (Fargate task, cần assign_public_ip = true)"
  value       = [for az in local.azs : aws_subnet.public[az].id]
}

output "rds_security_group_id" {
  description = "SG của RDS PostgreSQL"
  value       = aws_security_group.rds.id
}

output "vpc_id" {
  description = "ID của VPC"
  value       = aws_vpc.main.id
}

output "vpc_link_security_group_id" {
  description = "SG của API Gateway VPC Link"
  value       = aws_security_group.vpc_link.id
}
