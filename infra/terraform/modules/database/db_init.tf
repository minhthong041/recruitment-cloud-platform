# Task ECS một lần: tạo user và database cho từng service trên RDS.
# RDS nằm trong subnet private nên không chạy psql từ máy cá nhân được; task chạy trong VPC thay thế.

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  db_init_image = "public.ecr.aws/docker/library/postgres:16-alpine" # ECR Public, không bị giới hạn lượt kéo như Docker Hub
  # psql nhận mật khẩu qua biến -v, SQL dùng :'user_pw' để chèn an toàn dưới dạng chuỗi.
  db_init_psql_vars = join(" ", [for svc in keys(local.db_services) : format("-v %s_pw=\"$%s_PW\"", svc, upper(svc))])
}

resource "aws_cloudwatch_log_group" "db_init" {
  name              = "/ecs/${var.project_name}/db-init"
  retention_in_days = 7
}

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

resource "aws_iam_role" "db_init_execution" {
  name               = "${var.project_name}-db-init-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

resource "aws_iam_role_policy_attachment" "db_init_execution" {
  role       = aws_iam_role.db_init_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Chỉ đọc đúng secret master và 3 secret service.
data "aws_iam_policy_document" "db_init_secrets" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = concat(
      [aws_db_instance.postgres.master_user_secret[0].secret_arn],
      [for s in aws_secretsmanager_secret.service : s.arn],
    )
  }
}

resource "aws_iam_role_policy" "db_init_secrets" {
  name   = "read-db-secrets"
  role   = aws_iam_role.db_init_execution.id
  policy = data.aws_iam_policy_document.db_init_secrets.json
}

resource "aws_ecs_task_definition" "db_init" {
  family                   = "${var.project_name}-db-init"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.db_init_execution.arn

  container_definitions = jsonencode([{
    name       = "db-init"
    image      = local.db_init_image
    essential  = true
    entryPoint = ["sh", "-c"]
    command    = ["printf '%s\\n' \"$INIT_SQL\" | psql -v ON_ERROR_STOP=1 ${local.db_init_psql_vars}"]

    environment = [
      { name = "PGHOST", value = aws_db_instance.postgres.address },
      { name = "PGPORT", value = tostring(aws_db_instance.postgres.port) },
      { name = "PGUSER", value = aws_db_instance.postgres.username },
      { name = "PGDATABASE", value = "postgres" },
      { name = "PGSSLMODE", value = "require" },
      { name = "INIT_SQL", value = templatefile("${path.module}/db_init.sql.tftpl", { services = local.db_services }) },
    ]

    # ECS lấy giá trị từ Secrets Manager lúc khởi động task; mật khẩu không nằm trong task definition.
    secrets = concat(
      [{ name = "PGPASSWORD", valueFrom = "${aws_db_instance.postgres.master_user_secret[0].secret_arn}:password::" }],
      [for svc, s in aws_secretsmanager_secret.service : { name = "${upper(svc)}_PW", valueFrom = "${s.arn}:password::" }],
    )

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.db_init.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "db-init"
      }
    }
  }])
}

locals {
  # Đường dẫn tuyệt đối bắt đầu bằng ổ đĩa (C:) nghĩa là đang chạy trên Windows.
  db_init_on_windows = length(regexall("^[A-Za-z]:", abspath(path.root))) > 0

  db_init_aws_args = "--region ${data.aws_region.current.region} --cluster ${var.ecs_cluster_arn}"
  db_init_network  = "awsvpcConfiguration={subnets=[${join(",", var.db_init_subnet_ids)}],securityGroups=[${var.ecs_security_group_id}],assignPublicIp=ENABLED}"

  # Chạy task, chờ task dừng rồi kiểm tra exit code; task lỗi thì apply báo lỗi.
  # Script PowerShell không dùng dấu ngoặc kép và chữ có dấu để Windows truyền nguyên vẹn qua dòng lệnh.
  db_init_script_sh = <<-EOT
    set -e
    ARN=$(aws ecs run-task ${local.db_init_aws_args} --task-definition ${aws_ecs_task_definition.db_init.arn} --launch-type FARGATE --network-configuration '${local.db_init_network}' --query 'tasks[0].taskArn' --output text)
    echo "db-init task: $ARN"
    aws ecs wait tasks-stopped ${local.db_init_aws_args} --tasks "$ARN"
    CODE=$(aws ecs describe-tasks ${local.db_init_aws_args} --tasks "$ARN" --query 'tasks[0].containers[0].exitCode' --output text)
    if [ "$CODE" != "0" ]; then
      echo "db-init failed (exit code $CODE), see: aws logs tail ${aws_cloudwatch_log_group.db_init.name} --since 30m" >&2
      exit 1
    fi
    echo "db-init done"
  EOT

  db_init_script_ps = <<-EOT
    $ErrorActionPreference = 'Stop'
    $arn = aws ecs run-task ${local.db_init_aws_args} --task-definition ${aws_ecs_task_definition.db_init.arn} --launch-type FARGATE --network-configuration '${local.db_init_network}' --query 'tasks[0].taskArn' --output text
    if ($LASTEXITCODE -ne 0) { exit 1 }
    Write-Output ('db-init task: ' + $arn)
    aws ecs wait tasks-stopped ${local.db_init_aws_args} --tasks $arn
    if ($LASTEXITCODE -ne 0) { exit 1 }
    $code = aws ecs describe-tasks ${local.db_init_aws_args} --tasks $arn --query 'tasks[0].containers[0].exitCode' --output text
    if ($code -ne '0') {
      [Console]::Error.WriteLine('db-init failed (exit code ' + $code + '), see: aws logs tail ${aws_cloudwatch_log_group.db_init.name} --since 30m')
      exit 1
    }
    Write-Output 'db-init done'
  EOT
}

# Tự chạy task db-init khi apply lần đầu, khi SQL/task definition đổi hoặc khi mật khẩu đổi.
# Apply chờ task dừng (thường 1–2 phút) và báo lỗi nếu psql thoát khác 0.
# Cần AWS CLI v2 trên máy chạy apply; dùng chung credential với Terraform.
resource "terraform_data" "db_init" {
  triggers_replace = [
    aws_ecs_task_definition.db_init.arn,
    aws_db_instance.postgres.resource_id,
    [for v in aws_secretsmanager_secret_version.service : v.version_id],
  ]

  provisioner "local-exec" {
    interpreter = local.db_init_on_windows ? ["powershell", "-NoProfile", "-NonInteractive", "-Command"] : ["/bin/sh", "-c"]
    command     = local.db_init_on_windows ? local.db_init_script_ps : local.db_init_script_sh
  }

  depends_on = [aws_iam_role_policy.db_init_secrets, aws_iam_role_policy_attachment.db_init_execution]
}
