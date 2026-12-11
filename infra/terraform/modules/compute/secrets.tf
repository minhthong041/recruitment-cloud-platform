# DJANGO_SECRET_KEY cho 2 service Django: sinh ngẫu nhiên, lưu ở Secrets Manager, ECS đưa vào biến môi trường.

resource "random_password" "django_secret_key" {
  for_each = toset(["user", "job"])

  length  = 50
  special = true
}

resource "aws_secretsmanager_secret" "django" {
  for_each = random_password.django_secret_key

  name        = "${var.project_name}/app/${each.key}-service/django-secret-key"
  description = "DJANGO_SECRET_KEY for ${each.key}-service"

  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "django" {
  for_each = random_password.django_secret_key

  secret_id     = aws_secretsmanager_secret.django[each.key].id
  secret_string = each.value.result
}

# INTERNAL_API_TOKEN: header X-Internal-Token khi application/recommendation gọi /api/users/internal/*,
# /api/jobs/internal/*. Một giá trị chung cho 4 service; chỉ chữ và số để đặt thẳng vào header HTTP.
resource "random_password" "internal_api_token" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "internal_api_token" {
  name        = "${var.project_name}/app/internal-api-token"
  description = "INTERNAL_API_TOKEN shared by user, application and recommendation services"

  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "internal_api_token" {
  secret_id     = aws_secretsmanager_secret.internal_api_token.id
  secret_string = random_password.internal_api_token.result
}
