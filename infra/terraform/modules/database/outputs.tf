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
