# Mọi alarm gửi vào topic này khi bật và khi hết, SNS chuyển tiếp qua email.
# Không bật mã hóa bằng key mặc định alias/aws/sns: CloudWatch không có quyền dùng key đó nên sẽ không gửi được cảnh báo.
resource "aws_sns_topic" "alerts" {
  name = "${var.project_name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  for_each = toset(var.alert_emails)

  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = each.value
}
