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
