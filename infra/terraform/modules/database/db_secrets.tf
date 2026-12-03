# Mỗi service có user PostgreSQL riêng, chỉ là chủ database của mình (database-per-service).
# Mật khẩu sinh ngẫu nhiên, lưu ở Secrets Manager; ECS (việc 12) đọc secret và đưa vào biến môi trường.

locals {
  db_services = {
    user        = "user_db"
    job         = "job_db"
    application = "application_db"
  }
}

resource "random_password" "service" {
  for_each = local.db_services

  length  = 32
  special = false # tránh phải mã hóa ký tự đặc biệt trong DATABASE_URL
}

resource "aws_secretsmanager_secret" "service" {
  for_each = local.db_services

  name        = "${var.project_name}/db/${each.key}-service"
  description = "PostgreSQL credentials for ${each.key}-service"

  # Xóa ngay khi destroy để tạo lại được cùng tên; môi trường đồ án không cần thời gian chờ khôi phục.
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "service" {
  for_each = local.db_services

  secret_id = aws_secretsmanager_secret.service[each.key].id
  secret_string = jsonencode({
    username = "${each.key}_service"
    password = random_password.service[each.key].result
    host     = aws_db_instance.postgres.address
    port     = aws_db_instance.postgres.port
    dbname   = each.value
    # application-service (FastAPI) đọc một chuỗi DATABASE_URL duy nhất.
    url = "postgresql+asyncpg://${each.key}_service:${random_password.service[each.key].result}@${aws_db_instance.postgres.address}:${aws_db_instance.postgres.port}/${each.value}"
  })
}
