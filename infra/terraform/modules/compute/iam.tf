data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

# --- Execution role: ECS dùng để kéo image, ghi log và đọc secret lúc khởi động task ---

resource "aws_iam_role" "execution" {
  name               = "${var.project_name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = concat(
      values(var.db_secret_arns),
      [for s in aws_secretsmanager_secret.django : s.arn],
      [aws_secretsmanager_secret.internal_api_token.arn],
    )
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  name   = "read-app-secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# --- Task role: quyền của code trong container. Mỗi service một role, chỉ cấp đúng thứ nó dùng ---
# application: S3 (CV, ảnh); recommendation: DynamoDB; user/job: không quyền AWS. SQS bổ sung ở Đợt 3.

resource "aws_iam_role" "task" {
  for_each = local.services

  name               = "${var.project_name}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

data "aws_iam_policy_document" "recommendation_dynamodb" {
  statement {
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
      "dynamodb:BatchGetItem",
      "dynamodb:BatchWriteItem",
    ]
    resources = [var.events_table_arn, "${var.events_table_arn}/index/*"]
  }
}

resource "aws_iam_role_policy" "recommendation_dynamodb" {
  name   = "events-table"
  role   = aws_iam_role.task["recommendation"].id
  policy = data.aws_iam_policy_document.recommendation_dynamodb.json
}

# Pre-signed URL được ký bằng credentials của task role, nên role phải có chính quyền mà URL cấp.
# PutObject: upload CV/avatar/logo (pre-signed POST). GetObject: head_object khi nộp hồ sơ và pre-signed GET tải CV.
# ListBucket: thiếu thì S3 trả 403 thay vì 404 khi key chưa có (xem _cv_exists trong routers/applications.py).
data "aws_iam_policy_document" "application_s3" {
  statement {
    actions = ["s3:PutObject"]
    resources = [
      "${var.cv_bucket_arn}/cv/*",
      "${var.media_bucket_arn}/avatars/*",
      "${var.media_bucket_arn}/logos/*",
    ]
  }

  statement {
    actions   = ["s3:GetObject"]
    resources = ["${var.cv_bucket_arn}/cv/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [var.cv_bucket_arn]
    # Không thêm điều kiện s3:prefix: HeadObject không gửi kèm khóa này nên điều kiện sẽ không khớp, lại thành 403.
  }
}

resource "aws_iam_role_policy" "application_s3" {
  name   = "upload-buckets"
  role   = aws_iam_role.task["application"].id
  policy = data.aws_iam_policy_document.application_s3.json
}

# Gửi sự kiện hồ sơ (ApplicationSubmitted, ApplicationStatusChanged) lên SQS. Chỉ gửi, không đọc hay xóa.
data "aws_iam_policy_document" "application_sqs" {
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [var.events_queue_arn]
  }
}

resource "aws_iam_role_policy" "application_sqs" {
  name   = "events-queue"
  role   = aws_iam_role.task["application"].id
  policy = data.aws_iam_policy_document.application_sqs.json
}

# ECS Exec: SSM agent trong task mở kênh tới Session Manager. Chỉ tạo khi bật enable_execute_command.
data "aws_iam_policy_document" "ecs_exec" {
  statement {
    actions = [
      "ssmmessages:CreateControlChannel",
      "ssmmessages:CreateDataChannel",
      "ssmmessages:OpenControlChannel",
      "ssmmessages:OpenDataChannel",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "ecs_exec" {
  for_each = var.enable_execute_command ? aws_iam_role.task : {}

  name   = "ecs-exec"
  role   = each.value.id
  policy = data.aws_iam_policy_document.ecs_exec.json
}

resource "aws_iam_role_policy" "user_account_status" {
  name = "user-account-status"
  role = aws_iam_role.task["user"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "cognito-idp:AdminListGroupsForUser",
        "cognito-idp:AdminDisableUser",
        "cognito-idp:AdminEnableUser",
      ]
      Resource = var.user_pool_arn
    }]
  })
}
