# Việc 12 sẽ bổ sung ALB, task definition và Fargate service cho 4 service.
# Hiện mới có cluster để chạy task db-init (việc 10).

resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-cluster"

  # Container Insights tính phí theo metric; bật lại ở Đợt 3 nếu cần giám sát.
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}
