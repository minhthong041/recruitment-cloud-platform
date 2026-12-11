# Mỗi Lambda một role, chỉ có quyền mà code thực sự gọi (docs/db/notification-db.md).

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "notification" {
  for_each = local.functions

  name               = "${var.project_name}-notification-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "notification_logs" {
  for_each = local.functions

  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.notification[each.key].arn}:*"]
  }
}

resource "aws_iam_role_policy" "notification_logs" {
  for_each = local.functions

  name   = "logs"
  role   = aws_iam_role.notification[each.key].id
  policy = data.aws_iam_policy_document.notification_logs[each.key].json
}

data "aws_iam_policy_document" "consumer" {
  statement {
    sid       = "ReadEvents"
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [aws_sqs_queue.events.arn]
  }

  statement {
    sid       = "SaveNotifications"
    actions   = ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:UpdateItem"]
    resources = [var.notifications_table_arn]
  }

  # Khi còn sandbox, SES kiểm tra quyền trên cả identity của người nhận, nên không giới hạn được
  # resource vào riêng địa chỉ gửi. Thay vào đó khóa địa chỉ gửi bằng điều kiện ses:FromAddress.
  statement {
    sid       = "SendEmail"
    actions   = ["ses:SendEmail"]
    resources = ["arn:aws:ses:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:identity/*"]

    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.ses_sender_email]
    }
  }
}

resource "aws_iam_role_policy" "consumer" {
  name   = "events-notifications-email"
  role   = aws_iam_role.notification["consumer"].id
  policy = data.aws_iam_policy_document.consumer.json
}

data "aws_iam_policy_document" "api" {
  statement {
    sid       = "ListNotifications"
    actions   = ["dynamodb:Query"]
    resources = [var.notifications_table_arn, "${var.notifications_table_arn}/index/unread-index"]
  }

  statement {
    sid       = "MarkRead"
    actions   = ["dynamodb:UpdateItem"]
    resources = [var.notifications_table_arn]
  }
}

resource "aws_iam_role_policy" "api" {
  name   = "notifications-table"
  role   = aws_iam_role.notification["api"].id
  policy = data.aws_iam_policy_document.api.json
}
