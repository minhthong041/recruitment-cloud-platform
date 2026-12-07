# Lambda trigger của User Pool (việc 16). Code ở services/cognito-triggers/src, chỉ dùng thư viện chuẩn
# và boto3 có sẵn trong runtime nên đóng gói thẳng thư mục src, terraform apply là cập nhật code.
# Không gắn VPC: không truy cập database, chỉ gọi API Cognito.

locals {
  triggers_src = "${path.module}/../../../../services/cognito-triggers/src"

  triggers = {
    pre_sign_up = {
      handler     = "pre_sign_up.handler"
      description = "Tu choi dang ky khi custom:role khong phai candidate/employer"
    }
    post_confirmation = {
      handler     = "post_confirmation.handler"
      description = "Gan group Cognito theo custom:role sau khi xac nhan dang ky"
    }
    pre_token_generation = {
      handler     = "pre_token_generation.handler"
      description = "Them claim groups (khong dau hai cham) vao ID token cho header x-user-groups"
    }
  }
}

data "archive_file" "triggers" {
  type       = "zip"
  source_dir = local.triggers_src
  excludes   = ["**/__pycache__/**"]
  # Cố định quyền file trong zip: không đặt thì Windows ghi 0666, Linux/macOS ghi 0644, nên hash zip
  # khác nhau theo máy chạy apply và Lambda bị cập nhật lại mỗi lần.
  output_file_mode = "0644"
  # Thư mục .terraform/ đã nằm trong .gitignore.
  output_path = "${path.root}/.terraform/build/cognito-triggers.zip"
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Mỗi trigger một role: chỉ Post-Confirmation có quyền gọi Cognito.
resource "aws_iam_role" "trigger" {
  for_each = local.triggers

  name               = "${var.project_name}-cognito-${replace(each.key, "_", "-")}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

# Ghi log vào đúng log group của function (log group do Terraform tạo bên dưới).
data "aws_iam_policy_document" "trigger_logs" {
  for_each = local.triggers

  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.trigger[each.key].arn}:*"]
  }
}

resource "aws_iam_role_policy" "trigger_logs" {
  for_each = local.triggers

  name   = "logs"
  role   = aws_iam_role.trigger[each.key].id
  policy = data.aws_iam_policy_document.trigger_logs[each.key].json
}

data "aws_iam_policy_document" "add_user_to_group" {
  statement {
    actions   = ["cognito-idp:AdminAddUserToGroup"]
    resources = [aws_cognito_user_pool.main.arn]
  }
}

# Policy tách khỏi role nên không vòng phụ thuộc: role -> function -> user pool -> policy.
resource "aws_iam_role_policy" "add_user_to_group" {
  name   = "add-user-to-group"
  role   = aws_iam_role.trigger["post_confirmation"].id
  policy = data.aws_iam_policy_document.add_user_to_group.json
}

resource "aws_cloudwatch_log_group" "trigger" {
  for_each = local.triggers

  name              = "/aws/lambda/${var.project_name}-cognito-${replace(each.key, "_", "-")}"
  retention_in_days = 7
}

resource "aws_lambda_function" "trigger" {
  for_each = local.triggers

  function_name    = "${var.project_name}-cognito-${replace(each.key, "_", "-")}"
  description      = each.value.description
  role             = aws_iam_role.trigger[each.key].arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = each.value.handler
  filename         = data.archive_file.triggers.output_path
  source_code_hash = data.archive_file.triggers.output_base64sha256
  memory_size      = 128
  # Cognito chỉ chờ trigger tối đa 5 giây.
  timeout = 5

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.trigger[each.key].name
  }

  depends_on = [aws_iam_role_policy.trigger_logs]
}

resource "aws_lambda_permission" "cognito" {
  for_each = local.triggers

  statement_id  = "AllowCognitoInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.trigger[each.key].function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.main.arn
}
