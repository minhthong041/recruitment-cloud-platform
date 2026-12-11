output "events_queue_url" {
  description = "URL hàng đợi sự kiện hồ sơ"
  value       = aws_sqs_queue.events.url
}

output "events_queue_arn" {
  description = "ARN hàng đợi sự kiện hồ sơ"
  value       = aws_sqs_queue.events.arn
}

output "events_queue_name" {
  description = "Tên hàng đợi sự kiện, dùng cho dashboard"
  value       = aws_sqs_queue.events.name
}

output "events_dlq_name" {
  description = "Tên DLQ, dùng cho Alarm"
  value       = aws_sqs_queue.events_dlq.name
}

output "events_dlq_url" {
  description = "URL DLQ, dùng để xem message lỗi"
  value       = aws_sqs_queue.events_dlq.url
}

output "function_names" {
  description = "Tên hai Lambda, điền vào Variable LAMBDA_NOTIFICATION_CONSUMER và LAMBDA_NOTIFICATION_API"
  value       = { for name, fn in aws_lambda_function.notification : name => fn.function_name }
}

output "function_arns" {
  description = "ARN hai Lambda, dùng cấp quyền deploy cho GitHub Actions"
  value       = { for name, fn in aws_lambda_function.notification : name => fn.arn }
}

output "api_invoke_arn" {
  description = "Invoke ARN của Lambda api, dùng cho integration của API Gateway"
  value       = aws_lambda_function.notification["api"].invoke_arn
}

output "log_group_names" {
  description = "CloudWatch log group của hai Lambda"
  value       = { for name, lg in aws_cloudwatch_log_group.notification : name => lg.name }
}
