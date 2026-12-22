# 4 service chạy trên Fargate Spot ở subnet public (có public IP để kéo image và gọi API AWS, không cần NAT).
# Gọi nhau nội bộ qua ECS Service Connect (namespace trong main.tf), không đi qua ALB.
# Tên ECS service và ECR repository là "<khóa>-service", khớp với workflow deploy-ecs.yml.

locals {
  container_port = 8000

  # Gọi nội bộ qua ECS Service Connect: tên "<khóa>-service" cổng 8000, giống tên trong docker compose.
  internal_urls = {
    JOB_SERVICE_URL  = "http://job-service:${local.container_port}"
    USER_SERVICE_URL = "http://user-service:${local.container_port}"
  }

  internal_api_token_secret = {
    INTERNAL_API_TOKEN = aws_secretsmanager_secret.internal_api_token.arn
  }

  django_environment = {
    DJANGO_DEBUG         = "false"
    DJANGO_ALLOWED_HOSTS = "*" # ALB gọi health check bằng IP của task; chỉ ALB internal tới được container
    DB_PORT              = tostring(var.db_port)
  }

  # Django đọc từng key của secret PostgreSQL (việc 10) làm DB_*.
  django_db_secrets = {
    for svc in ["user", "job"] : svc => {
      DB_HOST           = "${var.db_secret_arns[svc]}:host::"
      DB_NAME           = "${var.db_secret_arns[svc]}:dbname::"
      DB_USER           = "${var.db_secret_arns[svc]}:username::"
      DB_PASSWORD       = "${var.db_secret_arns[svc]}:password::"
      DJANGO_SECRET_KEY = aws_secretsmanager_secret.django[svc].arn
    }
  }

  services = {
    user = {
      path     = "users"
      priority = 10
      environment = merge(local.django_environment, {
        COGNITO_USER_POOL_ID = var.user_pool_id
        JOB_SERVICE_URL      = local.internal_urls.JOB_SERVICE_URL
        # Kiểm tra employer chỉ xem hồ sơ ứng viên đã nộp vào tin của mình (API nội bộ, việc 72).
        APPLICATION_SERVICE_URL = "http://application-service:${local.container_port}"
      })
      secrets = merge(local.django_db_secrets["user"], local.internal_api_token_secret)
    }
    job = {
      path     = "jobs"
      priority = 20
      environment = merge(local.django_environment, {
        USER_SERVICE_URL = local.internal_urls.USER_SERVICE_URL
      })
      secrets = merge(local.django_db_secrets["job"], local.internal_api_token_secret)
    }
    application = {
      path     = "applications"
      priority = 30
      environment = merge(local.internal_urls, {
        AWS_REGION        = data.aws_region.current.region
        CV_BUCKET_NAME    = var.cv_bucket_name
        MEDIA_BUCKET_NAME = var.media_bucket_name
        MEDIA_BASE_URL    = var.media_base_url
        SQS_QUEUE_URL     = var.events_queue_url
      })
      secrets = merge(local.internal_api_token_secret, {
        DATABASE_URL = "${var.db_secret_arns["application"]}:url::"
      })
    }
    recommendation = {
      path     = "recommendations"
      priority = 40
      environment = merge(local.internal_urls, {
        AWS_REGION        = data.aws_region.current.region
        EVENTS_TABLE_NAME = var.events_table_name
      })
      secrets = local.internal_api_token_secret
    }
  }
}

resource "aws_cloudwatch_log_group" "service" {
  for_each = local.services

  name              = "/ecs/${var.project_name}/${each.key}-service"
  retention_in_days = 7
}

resource "aws_ecs_task_definition" "service" {
  for_each = local.services

  family                   = "${var.project_name}-${each.key}-service"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task[each.key].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64" # image build với --platform linux/amd64
  }

  container_definitions = jsonencode([merge(
    {
      name      = "app"
      image     = "${var.ecr_repository_urls["${each.key}-service"]}:latest"
      essential = true

      # Service Connect (việc 26) tham chiếu cổng theo tên "http".
      portMappings = [{
        name          = "http"
        containerPort = local.container_port
        protocol      = "tcp"
        appProtocol   = "http"
      }]

      environment = [for name, value in each.value.environment : { name = name, value = value }]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.service[each.key].name
          awslogs-region        = data.aws_region.current.region
          awslogs-stream-prefix = "app"
        }
      }
    },
    # Bỏ hẳn khóa "secrets" khi rỗng để plan sau không báo thay đổi giả.
    length(each.value.secrets) > 0 ? {
      secrets = [for name, arn in each.value.secrets : { name = name, valueFrom = arn }]
    } : {},
  )])
}

resource "aws_ecs_service" "service" {
  for_each = local.services

  name            = "${each.key}-service"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.service[each.key].arn
  desired_count   = local.task_capacity[each.key].min # chỉ dùng khi tạo service

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 1
  }

  network_configuration {
    subnets          = var.public_subnet_ids
    security_groups  = [var.ecs_security_group_id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.service[each.key].arn
    container_name   = "app"
    container_port   = local.container_port
  }

  # Đăng ký tên "<khóa>" trong namespace; task khác gọi bằng http://<khóa>-service:8000.
  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.main.arn

    service {
      port_name      = "http" # tên cổng trong task definition
      discovery_name = each.key

      client_alias {
        port     = local.container_port
        dns_name = "${each.key}-service"
      }
    }

    # Log của proxy Service Connect, cùng log group với service.
    log_configuration {
      log_driver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.service[each.key].name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "service-connect"
      }
    }
  }

  # Cho container khởi động trước khi ALB bắt đầu tính health check.
  health_check_grace_period_seconds = 60

  # Deploy lỗi (task không healthy) thì tự quay về bản trước.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  propagate_tags = "SERVICE"

  # Chỉ có hiệu lực với task chạy sau khi bật; task đang chạy cần deploy lại.
  enable_execute_command = var.enable_execute_command

  # Workflow deploy-ecs.yml đăng ký revision mới (image tag = commit SHA) và trỏ service sang đó.
  # Bỏ qua để `terraform apply` không kéo service về revision image :latest của Terraform.
  lifecycle {
    ignore_changes = [task_definition, desired_count]
  }

  depends_on = [
    aws_lb_listener_rule.service,
    aws_ecs_cluster_capacity_providers.main,
    aws_iam_role_policy.execution_secrets,
    aws_iam_role_policy_attachment.execution,
  ]
}
