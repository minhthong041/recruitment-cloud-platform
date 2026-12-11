output "dynamodb_table_arns" {
  description = "ARN các bảng DynamoDB, dùng cho IAM Task Role ở việc 12"
  value = {
    notifications         = aws_dynamodb_table.notifications.arn
    recommendation_events = aws_dynamodb_table.recommendation_events.arn
  }
}

output "dynamodb_table_names" {
  description = "Tên bảng, điền vào NOTIFICATIONS_TABLE và EVENTS_TABLE_NAME"
  value = {
    notifications         = aws_dynamodb_table.notifications.name
    recommendation_events = aws_dynamodb_table.recommendation_events.name
  }
}

output "rds_address" {
  description = "Hostname của RDS, điền vào DB_HOST và DATABASE_URL"
  value       = aws_db_instance.postgres.address
}

output "rds_port" {
  description = "Cổng PostgreSQL"
  value       = aws_db_instance.postgres.port
}

output "rds_master_username" {
  description = "User master, chỉ dùng cho task db-init"
  value       = aws_db_instance.postgres.username
}

output "rds_master_secret_arn" {
  description = "ARN secret chứa mật khẩu master (RDS tự quản lý)"
  value       = aws_db_instance.postgres.master_user_secret[0].secret_arn
}

output "db_secret_arns" {
  description = "ARN secret của từng service (username, password, host, port, dbname, url), dùng ở việc 12"
  value       = { for svc, s in aws_secretsmanager_secret.service : svc => s.arn }
}

output "db_init_task_definition_arn" {
  description = "Task definition db-init, chạy lại thủ công bằng aws ecs run-task nếu cần"
  value       = aws_ecs_task_definition.db_init.arn
}

output "rds_instance_identifier" {
  description = "Tên (DB identifier) của RDS instance, dùng cho CloudWatch dashboard"
  value       = aws_db_instance.postgres.identifier
}

output "rds_instance_arn" {
  description = "ARN của RDS instance, để workflow deploy kiểm tra trạng thái trước khi migrate"
  value       = aws_db_instance.postgres.arn
}
