output "alerts_topic_arn" {
  description = "SNS topic nhận cảnh báo"
  value       = aws_sns_topic.alerts.arn
}

output "alarm_names" {
  description = "Tên các CloudWatch alarm"
  value = concat(
    [
      aws_cloudwatch_metric_alarm.api_5xx.alarm_name,
      aws_cloudwatch_metric_alarm.api_latency.alarm_name,
      aws_cloudwatch_metric_alarm.dlq.alarm_name,
    ],
    [for a in aws_cloudwatch_metric_alarm.ecs_cpu : a.alarm_name],
  )
}

output "dashboard_url" {
  description = "Link mở CloudWatch dashboard"
  value       = "https://${local.region}.console.aws.amazon.com/cloudwatch/home?region=${local.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}
