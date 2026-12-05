# 4 service chạy trên Fargate Spot ở subnet public (có public IP để kéo image và gọi API AWS, không cần NAT).
# Tên ECS service và ECR repository là "<khóa>-service", khớp với workflow deploy-ecs.yml.

locals {
  container_port = 8000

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
      path        = "users"
      priority    = 10
      environment = local.django_environment
      secrets     = local.django_db_secrets["user"]
    }
    job = {
      path        = "jobs"
      priority    = 20
      environment = local.django_environment
      secrets     = local.django_db_secrets["job"]
    }
    application = {
      path     = "applications"
      priority = 30
      environment = {
        AWS_REGION = data.aws_region.current.region
      }
      secrets = {
        DATABASE_URL = "${var.db_secret_arns["application"]}:url::"
      }
    }
    recommendation = {
      path     = "recommendations"
      priority = 40
      environment = {
        AWS_REGION        = data.aws_region.current.region
        EVENTS_TABLE_NAME = var.events_table_name
      }
      secrets = {}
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

      portMappings = [{ containerPort = local.container_port, protocol = "tcp" }]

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
    # Bỏ hẳn khóa "secrets" khi rỗng (recommendation) để plan sau không báo thay đổi giả.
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
  desired_count   = var.desired_count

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

  # Cho container khởi động trước khi ALB bắt đầu tính health check.
  health_check_grace_period_seconds = 60

  # Deploy lỗi (task không healthy) thì tự quay về bản trước.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  propagate_tags = "SERVICE"

  # Workflow deploy-ecs.yml đăng ký revision mới (image tag = commit SHA) và trỏ service sang đó.
  # Bỏ qua để `terraform apply` không kéo service về revision image :latest của Terraform.
  lifecycle {
    ignore_changes = [task_definition]
  }

  depends_on = [
    aws_lb_listener_rule.service,
    aws_ecs_cluster_capacity_providers.main,
    aws_iam_role_policy.execution_secrets,
    aws_iam_role_policy_attachment.execution,
  ]
}
