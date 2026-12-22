# Điểm vào của hạ tầng. Mỗi nhóm tài nguyên là một module trong ./modules.
#
#   modules/network      VPC 2 AZ, subnet public/private, Security Group
#   modules/database     RDS PostgreSQL (Single-AZ khi dev), DynamoDB tables
#   modules/storage      S3 (frontend, CV, ảnh)
#   modules/cdn          CloudFront cho web React, /api/* chuyển tới API Gateway
#   modules/auth         Cognito User Pool + nhóm candidate/employer/admin + Lambda trigger
#   modules/compute      ECS Cluster, Fargate services, ALB, Auto Scaling (ECR đang ở file này)
#   modules/api          API Gateway HTTP API, VPC Link, Cognito JWT Authorizer
#   modules/messaging    SQS + DLQ, SES, Lambda Notification
#   modules/monitoring   CloudWatch Dashboard, Alarms, SNS gửi email cảnh báo
#   modules/cicd         IAM role cho GitHub Actions (OIDC) deploy lên ECS và frontend

# Tạo đầu tiên: cảnh báo chi phí để tránh phát sinh ngoài ý muốn.
resource "aws_budgets_budget" "monthly" {
  name         = "${var.project_name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  cost_types {
    include_credit = false
  }

  # Báo sớm khi chi phí thực tế vượt 50% và 80% ngân sách tháng.
  dynamic "notification" {
    for_each = [50, 80]

    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = var.budget_alert_emails
    }
  }

  # Báo khi AWS dự báo cuối tháng sẽ vượt ngân sách.
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = var.budget_alert_emails
  }
}

resource "aws_ecr_repository" "service" {
  for_each = toset(var.services)

  name                 = each.key
  image_tag_mutability = "MUTABLE"
  force_delete         = true # cho phép `terraform destroy` xóa cả image sau khi bảo vệ

  image_scanning_configuration {
    scan_on_push = true
  }
}

# Mỗi lần deploy thêm một image tag commit SHA: chỉ giữ 10 image gần nhất (đủ để rollback) cho đỡ phí lưu trữ.
resource "aws_ecr_lifecycle_policy" "service" {
  for_each = aws_ecr_repository.service

  repository = each.value.name
  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Xóa image không còn tag sau 1 ngày"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 1
        }
        action = { type = "expire" }
      },
      {
        rulePriority = 2
        description  = "Giữ 10 image gần nhất"
        selection = {
          tagStatus   = "any"
          countType   = "imageCountMoreThan"
          countNumber = 10
        }
        action = { type = "expire" }
      },
    ]
  })
}

module "network" {
  source = "./modules/network"

  project_name = var.project_name
  vpc_cidr     = var.vpc_cidr
}

module "database" {
  source = "./modules/database"

  project_name          = var.project_name
  private_subnet_ids    = module.network.private_subnet_ids
  rds_security_group_id = module.network.rds_security_group_id
  ecs_cluster_arn       = module.compute.ecs_cluster_arn
  db_init_subnet_ids    = module.network.public_subnet_ids
  ecs_security_group_id = module.network.ecs_security_group_id
}

module "storage" {
  source = "./modules/storage"

  project_name         = var.project_name
  cors_allowed_origins = concat(module.cdn.web_origins, ["http://localhost:5173"])
}

module "compute" {
  source = "./modules/compute"

  user_pool_id  = module.auth.user_pool_id
  user_pool_arn = module.auth.user_pool_arn

  project_name             = var.project_name
  vpc_id                   = module.network.vpc_id
  private_subnet_ids       = module.network.private_subnet_ids
  public_subnet_ids        = module.network.public_subnet_ids
  alb_security_group_id    = module.network.alb_security_group_id
  ecs_security_group_id    = module.network.ecs_security_group_id
  ecr_repository_urls      = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
  db_secret_arns           = module.database.db_secret_arns
  db_port                  = module.database.rds_port
  events_table_name        = module.database.dynamodb_table_names.recommendation_events
  events_table_arn         = module.database.dynamodb_table_arns.recommendation_events
  cv_bucket_name           = module.storage.bucket_names["cv"]
  media_bucket_name        = module.storage.bucket_names["media"]
  cv_bucket_arn            = module.storage.bucket_arns["cv"]
  media_bucket_arn         = module.storage.bucket_arns["media"]
  media_base_url           = module.cdn.media_base_url
  events_queue_url         = module.messaging.events_queue_url
  events_queue_arn         = module.messaging.events_queue_arn
  services_enabled         = var.services_enabled
  autoscaling_min_capacity = var.autoscaling_min_capacity
  autoscaling_max_capacity = var.autoscaling_max_capacity
  enable_execute_command   = var.enable_ecs_exec
}

module "auth" {
  source = "./modules/auth"

  project_name = var.project_name
}

module "api" {
  source = "./modules/api"

  project_name                   = var.project_name
  private_subnet_ids             = module.network.private_subnet_ids
  vpc_link_security_group_id     = module.network.vpc_link_security_group_id
  alb_listener_arn               = module.compute.alb_listener_arn
  api_paths                      = module.compute.api_paths
  jwt_issuer                     = module.auth.issuer_url
  jwt_audience                   = module.auth.app_client_id
  notification_lambda_invoke_arn = module.messaging.api_invoke_arn
  notification_lambda_name       = module.messaging.function_names["api"]
  throttling_rate_limit          = var.api_rate_limit
  throttling_burst_limit         = ceil(var.api_rate_limit * 2.5)
}

module "messaging" {
  source = "./modules/messaging"

  project_name             = var.project_name
  ses_sender_email         = var.ses_sender_email
  ses_recipient_emails     = var.ses_recipient_emails
  notifications_table_name = module.database.dynamodb_table_names.notifications
  notifications_table_arn  = module.database.dynamodb_table_arns.notifications
  frontend_base_url        = module.cdn.frontend_url
}

module "monitoring" {
  source = "./modules/monitoring"

  project_name            = var.project_name
  alert_emails            = var.budget_alert_emails
  api_id                  = module.api.api_id
  ecs_cluster_name        = module.compute.ecs_cluster_name
  ecs_service_names       = module.compute.ecs_service_names
  rds_instance_identifier = module.database.rds_instance_identifier
  queue_name              = module.messaging.events_queue_name
  dlq_name                = module.messaging.events_dlq_name
  lambda_function_names   = values(module.messaging.function_names)
}

module "cdn" {
  source = "./modules/cdn"

  project_name                         = var.project_name
  frontend_bucket_name                 = module.storage.bucket_names["frontend"]
  frontend_bucket_arn                  = module.storage.bucket_arns["frontend"]
  frontend_bucket_regional_domain_name = module.storage.bucket_regional_domain_names["frontend"]
  media_bucket_name                    = module.storage.bucket_names["media"]
  media_bucket_arn                     = module.storage.bucket_arns["media"]
  media_bucket_regional_domain_name    = module.storage.bucket_regional_domain_names["media"]
  api_endpoint                         = module.api.api_endpoint
  domain_name                          = var.domain_name
}

module "cicd" {
  source = "./modules/cicd"

  project_name             = var.project_name
  github_repository        = var.github_repository
  github_oidc_sub_prefix   = var.github_oidc_sub_prefix
  ecr_repository_arns      = [for repo in aws_ecr_repository.service : repo.arn]
  ecs_cluster_arn          = module.compute.ecs_cluster_arn
  ecs_service_arns         = values(module.compute.ecs_service_arns)
  task_definition_families = values(module.compute.task_definition_families)
  pass_role_arns           = concat([module.compute.execution_role_arn], values(module.compute.task_role_arns))
  log_group_arns           = values(module.compute.log_group_arns)
  rds_instance_arn         = module.database.rds_instance_arn

  frontend_bucket_arn         = module.storage.bucket_arns["frontend"]
  cloudfront_distribution_arn = module.cdn.distribution_arn
  lambda_function_arns        = values(module.messaging.function_arns)
}
