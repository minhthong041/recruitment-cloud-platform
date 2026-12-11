# GitHub Actions đăng nhập AWS bằng OIDC: mỗi lần chạy nhận credential tạm thời, không lưu access key trong repo.

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  region     = data.aws_region.current.region
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# Chỉ job của đúng repo, chạy trong GitHub Environment đã chỉ định, mới assume được role.
data "aws_iam_policy_document" "github_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${var.github_oidc_sub_prefix}:environment:${var.github_environment}"]
    }
  }
}

resource "aws_iam_role" "github_deploy" {
  name                 = "${var.project_name}-github-deploy"
  description          = "GitHub Actions (${var.github_repository}) deploy image lên ECS"
  assume_role_policy   = data.aws_iam_policy_document.github_assume.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "deploy_ecs" {
  statement {
    sid       = "EcrLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid = "EcrPush"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:CompleteLayerUpload",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
    ]
    resources = var.ecr_repository_arns
  }

  # Hai API này không giới hạn được theo tài nguyên.
  statement {
    sid       = "TaskDefinitions"
    actions   = ["ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition"]
    resources = ["*"]
  }

  statement {
    sid       = "Services"
    actions   = ["ecs:DescribeServices", "ecs:UpdateService"]
    resources = var.ecs_service_arns
  }

  # Task migrate: chỉ chạy task definition của các service, chỉ trên cluster của dự án.
  statement {
    sid       = "RunMigrateTask"
    actions   = ["ecs:RunTask"]
    resources = [for f in var.task_definition_families : "arn:aws:ecs:${local.region}:${local.account_id}:task-definition/${f}:*"]

    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = [var.ecs_cluster_arn]
    }
  }

  statement {
    sid       = "WatchMigrateTask"
    actions   = ["ecs:DescribeTasks"]
    resources = ["arn:aws:ecs:${local.region}:${local.account_id}:task/${element(split("/", var.ecs_cluster_arn), 1)}/*"]
  }

  statement {
    sid       = "PassTaskRoles"
    actions   = ["iam:PassRole"]
    resources = var.pass_role_arns

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }

  # Bước đầu job deploy: RDS đang stop thì dừng sớm với thông báo rõ, thay vì để task migrate timeout.
  statement {
    sid       = "CheckRdsStatus"
    actions   = ["rds:DescribeDBInstances"]
    resources = [var.rds_instance_arn]
  }

  statement {
    sid       = "ReadMigrateLogs"
    actions   = ["logs:GetLogEvents"]
    resources = [for arn in var.log_group_arns : "${arn}:log-stream:*"]
  }
}

resource "aws_iam_role_policy" "deploy_ecs" {
  name   = "deploy-ecs"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.deploy_ecs.json
}

# Workflow deploy-frontend: đồng bộ bản build lên bucket frontend rồi xóa cache CloudFront.
data "aws_iam_policy_document" "deploy_frontend" {
  statement {
    sid       = "FrontendList"
    actions   = ["s3:ListBucket"]
    resources = [var.frontend_bucket_arn]
  }

  statement {
    sid       = "FrontendWrite"
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = ["${var.frontend_bucket_arn}/*"]
  }

  statement {
    sid       = "InvalidateCache"
    actions   = ["cloudfront:CreateInvalidation"]
    resources = [var.cloudfront_distribution_arn]
  }
}

resource "aws_iam_role_policy" "deploy_frontend" {
  name   = "deploy-frontend"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.deploy_frontend.json
}

# Workflow deploy-lambda: chỉ thay code hai Lambda Notification, không sửa được cấu hình hay quyền.
data "aws_iam_policy_document" "deploy_lambda" {
  statement {
    sid = "UpdateCode"
    actions = [
      "lambda:UpdateFunctionCode",
      "lambda:GetFunctionConfiguration", # aws lambda wait function-updated
    ]
    resources = var.lambda_function_arns
  }
}

resource "aws_iam_role_policy" "deploy_lambda" {
  name   = "deploy-lambda"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.deploy_lambda.json
}
