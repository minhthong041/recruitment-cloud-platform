# Hai Lambda của Notification Service, dùng chung code ở services/notification-service/src:
#   consumer  nhận message SQS, lưu DynamoDB, gửi email qua SES
#   api       đọc và đánh dấu đã đọc thông báo, đứng sau API Gateway (modules/api)
# Không gắn VPC nên không cần NAT Gateway: chỉ gọi SQS, DynamoDB, SES và CloudWatch Logs.

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  functions = {
    consumer = {
      handler     = "sqs_consumer.lambda_handler"
      description = "Luu thong bao va gui email khi co su kien ho so tu SQS"
      timeout     = 15 # visibility timeout của hàng đợi (sqs.tf) phải gấp ít nhất 6 lần
      environment = {
        SES_SENDER_EMAIL  = var.ses_sender_email
        FRONTEND_BASE_URL = var.frontend_base_url
      }
    }
    api = {
      handler     = "api.lambda_handler"
      description = "API doc va danh dau da doc thong bao"
      timeout     = 29 # read-all cập nhật tới 200 item; API Gateway chờ tối đa 30 giây
      environment = {}
    }
  }
}

data "archive_file" "notification" {
  type             = "zip"
  source_dir       = "${path.module}/../../../../services/notification-service/src"
  excludes         = ["**/__pycache__/**"]
  output_file_mode = "0644"
  output_path      = "${path.root}/.terraform/build/notification.zip"
}

resource "aws_cloudwatch_log_group" "notification" {
  for_each = local.functions

  name              = "/aws/lambda/${var.project_name}-notification-${each.key}"
  retention_in_days = 7
}

resource "aws_lambda_function" "notification" {
  for_each = local.functions

  function_name    = "${var.project_name}-notification-${each.key}"
  description      = each.value.description
  role             = aws_iam_role.notification[each.key].arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = each.value.handler
  filename         = data.archive_file.notification.output_path
  source_code_hash = data.archive_file.notification.output_base64sha256
  memory_size      = 256
  timeout          = each.value.timeout

  environment {
    variables = merge({
      NOTIFICATIONS_TABLE = var.notifications_table_name
      LOG_LEVEL           = "INFO"
    }, each.value.environment)
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.notification[each.key].name
  }

  # Terraform chỉ đưa code lên lần đầu. Sau đó workflow deploy-lambda.yml cập nhật code,
  # nên bỏ qua để apply không ghi đè bản vừa deploy.
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [aws_iam_role_policy.notification_logs]
}

resource "aws_lambda_event_source_mapping" "events" {
  event_source_arn = aws_sqs_queue.events.arn
  function_name    = aws_lambda_function.notification["consumer"].arn
  batch_size       = 5

  # Chỉ giao lại message lỗi trong lô (handler trả batchItemFailures), không giao lại cả lô.
  function_response_types = ["ReportBatchItemFailures"]

  # Tài khoản chỉ có 10 suất Lambda chạy cùng lúc, SES sandbox chỉ gửi 1 email/giây.
  # 2 là mức thấp nhất AWS cho phép.
  scaling_config {
    maximum_concurrency = 2
  }

  # Role phải có quyền đọc SQS trước khi tạo mapping.
  depends_on = [aws_iam_role_policy.consumer]
}
