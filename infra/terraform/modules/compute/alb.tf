# ALB internal: chỉ nhận request từ API Gateway qua VPC Link (SG alb), chia theo đường dẫn /api/<tên>.

resource "aws_lb" "main" {
  name               = "${var.project_name}-alb"
  internal           = true
  load_balancer_type = "application"
  security_groups    = [var.alb_security_group_id]
  subnets            = var.private_subnet_ids

  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "service" {
  for_each = local.services

  name        = "${var.project_name}-${each.key}"
  port        = local.container_port
  protocol    = "HTTP"
  target_type = "ip" # Fargate dùng awsvpc nên đăng ký theo IP
  vpc_id      = var.vpc_id

  # Mặc định 300 giây; giảm để deploy nhanh hơn.
  deregistration_delay = 30

  health_check {
    path                = "/api/${each.value.path}/health"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  # Đường dẫn không thuộc service nào.
  default_action {
    type = "fixed-response"

    fixed_response {
      content_type = "application/json"
      message_body = jsonencode({ detail = "Not Found" })
      status_code  = "404"
    }
  }
}

resource "aws_lb_listener_rule" "service" {
  for_each = local.services

  listener_arn = aws_lb_listener.http.arn
  priority     = each.value.priority

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.service[each.key].arn
  }

  condition {
    path_pattern {
      values = ["/api/${each.value.path}", "/api/${each.value.path}/*"]
    }
  }
}

# API nội bộ /api/users/internal/*, /api/jobs/internal/* chỉ gọi qua Service Connect (không qua ALB). Request từ
# Internet tới các đường dẫn này (qua API Gateway → ALB) trả 404 trước khi tới rule của user (priority 10), job (20).
resource "aws_lb_listener_rule" "block_internal" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 5

  action {
    type = "fixed-response"

    fixed_response {
      content_type = "application/json"
      message_body = jsonencode({ detail = "Not Found" })
      status_code  = "404"
    }
  }

  condition {
    path_pattern {
      values = [
        "/api/users/internal", "/api/users/internal/*",
        "/api/jobs/internal", "/api/jobs/internal/*",
      ]
    }
  }
}

# Như trên cho /api/applications/internal/* (User Service gọi để kiểm quyền xem hồ sơ ứng viên).
# Rule riêng vì một điều kiện path_pattern chỉ nhận tối đa 5 giá trị.
resource "aws_lb_listener_rule" "block_internal_applications" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 6

  action {
    type = "fixed-response"

    fixed_response {
      content_type = "application/json"
      message_body = jsonencode({ detail = "Not Found" })
      status_code  = "404"
    }
  }

  condition {
    path_pattern {
      values = ["/api/applications/internal", "/api/applications/internal/*"]
    }
  }
}
