# Mọi alarm gửi email cả khi bật (alarm_actions) và khi trở lại bình thường (ok_actions).
# treat_missing_data = "notBreaching": khi tắt service hoặc không có request thì không có số liệu, không coi là lỗi.

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name        = "${var.project_name}-api-5xx"
  alarm_description = "API Gateway trả từ 5 lỗi 5xx trở lên trong 5 phút. Khi service_desired_count = 0, API trả 503 nên alarm này bật là bình thường."

  namespace   = "AWS/ApiGateway"
  metric_name = "5xx"
  dimensions  = { ApiId = var.api_id }
  statistic   = "Sum"
  period      = 300

  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 5
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# Cần 2 trong 3 khoảng 5 phút vượt ngưỡng, để một request chậm lẻ (Lambda khởi động lạnh) không gây báo động.
resource "aws_cloudwatch_metric_alarm" "api_latency" {
  alarm_name        = "${var.project_name}-api-latency-p95"
  alarm_description = "Độ trễ p95 của API Gateway vượt 2 giây trong 2 trên 3 khoảng 5 phút gần nhất."

  namespace          = "AWS/ApiGateway"
  metric_name        = "Latency" # mili giây, gồm cả thời gian service xử lý
  dimensions         = { ApiId = var.api_id }
  extended_statistic = "p95"
  period             = 300

  comparison_operator = "GreaterThanThreshold"
  threshold           = 2000
  evaluation_periods  = 3
  datapoints_to_alarm = 2
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "ecs_cpu" {
  for_each = toset(var.ecs_service_names)

  alarm_name        = "${var.project_name}-${each.key}-cpu"
  alarm_description = "CPU trung bình của ${each.key} vượt 80% trong 10 phút liên tiếp."

  namespace   = "AWS/ECS"
  metric_name = "CPUUtilization"
  dimensions = {
    ClusterName = var.ecs_cluster_name
    ServiceName = each.key
  }
  statistic = "Average"
  period    = 300

  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  evaluation_periods  = 2
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# Theo tài liệu SQS, một hàng đợi không hoạt động quá 6 giờ sẽ ngừng gửi số liệu. Dùng "ignore" để khi thiếu số liệu
# alarm giữ nguyên trạng thái: không tự tắt lúc chưa ai xử lý, cũng không báo nhầm khi DLQ trống lâu ngày.
resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name        = "${var.project_name}-events-dlq"
  alarm_description = "DLQ có message: Lambda thông báo xử lý lỗi 3 lần. Cách xem và đưa message về lại hàng đợi: infra/README.md, mục Thông báo."

  namespace   = "AWS/SQS"
  metric_name = "ApproximateNumberOfMessagesVisible"
  dimensions  = { QueueName = var.dlq_name }
  statistic   = "Maximum"
  period      = 60

  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  evaluation_periods  = 1
  treat_missing_data  = "ignore"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}
