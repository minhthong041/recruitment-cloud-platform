variable "project_name" {
  description = "Tiền tố đặt tên cho mọi tài nguyên"
  type        = string
}

variable "private_subnet_ids" {
  description = "Subnet private cho DB subnet group (cần ít nhất 2 AZ)"
  type        = list(string)
}

variable "rds_security_group_id" {
  description = "SG của RDS, chỉ cho ECS vào cổng 5432"
  type        = string
}

variable "db_instance_class" {
  description = "Cỡ máy RDS; db.t4g.micro là rẻ nhất cho PostgreSQL 16"
  type        = string
  default     = "db.t4g.micro"
}

variable "ecs_cluster_arn" {
  description = "Cluster chạy task db-init"
  type        = string
}

variable "db_init_subnet_ids" {
  description = "Subnet public cho task db-init (cần public IP để kéo image và gọi API AWS)"
  type        = list(string)
}

variable "ecs_security_group_id" {
  description = "SG của ECS, đã được phép ra RDS:5432 và HTTPS"
  type        = string
}
