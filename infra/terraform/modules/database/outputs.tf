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
