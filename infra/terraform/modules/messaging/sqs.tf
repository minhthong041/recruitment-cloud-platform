# Hàng đợi sự kiện hồ sơ: application-service gửi, Lambda sqs_consumer nhận. Định dạng message: docs/events.

resource "aws_sqs_queue" "events" {
  name = "${var.project_name}-application-events"

  # AWS khuyên ít nhất 6 lần timeout của Lambda consumer (15 giây). Message lỗi được giao lại sau khoảng này.
  visibility_timeout_seconds = 90
  receive_wait_time_seconds  = 20
  message_retention_seconds  = 345600 # 4 ngày
  sqs_managed_sse_enabled    = true

  # Nhận 3 lần vẫn lỗi thì chuyển sang DLQ.
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.events_dlq.arn
    maxReceiveCount     = 3
  })
}

# Message lỗi nằm ở đây để xem lại rồi gửi lại (redrive) sau khi sửa.
resource "aws_sqs_queue" "events_dlq" {
  name                      = "${var.project_name}-application-events-dlq"
  message_retention_seconds = 1209600 # 14 ngày, mức tối đa
  sqs_managed_sse_enabled   = true
}

# Chỉ hàng đợi chính được dùng DLQ này.
resource "aws_sqs_queue_redrive_allow_policy" "events_dlq" {
  queue_url = aws_sqs_queue.events_dlq.id

  redrive_allow_policy = jsonencode({
    redrivePermission = "byQueue"
    sourceQueueArns   = [aws_sqs_queue.events.arn]
  })
}
