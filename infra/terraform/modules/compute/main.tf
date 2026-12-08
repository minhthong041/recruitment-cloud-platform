data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-cluster"

  # Container Insights tính phí theo metric; bật lại ở Đợt 3 nếu cần giám sát.
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}

# Fargate Spot rẻ hơn khoảng 70%; AWS có thể thu hồi task (báo trước 2 phút) và ECS tự chạy task mới.
# Task db-init vẫn chạy FARGATE thường vì gọi run-task với --launch-type FARGATE.
resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 1
  }
}

# Namespace Cloud Map loại HTTP (không tạo Route 53 hosted zone) cho ECS Service Connect.
# Service gọi nhau bằng tên "<khóa>-service":8000; ECS tự cấu hình proxy trong mỗi task.
resource "aws_service_discovery_http_namespace" "main" {
  name        = var.project_name
  description = "ECS Service Connect namespace"
}
