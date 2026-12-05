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
