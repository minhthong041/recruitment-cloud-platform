# API Gateway HTTP API là cửa vào công khai duy nhất của backend.
# Request /api/<tên>/... đi qua VPC Link tới ALB internal, ALB chia tiếp theo đường dẫn tới service ECS.
# Đợt 2 bổ sung: Cognito JWT Authorizer trên route, chặn /api/users/internal.

resource "aws_apigatewayv2_api" "main" {
  name          = "${var.project_name}-api"
  protocol_type = "HTTP"
}

# VPC Link của HTTP API không cần NLB, gắn thẳng vào subnet private.
resource "aws_apigatewayv2_vpc_link" "main" {
  name               = "${var.project_name}-vpc-link"
  subnet_ids         = var.private_subnet_ids
  security_group_ids = [var.vpc_link_security_group_id]
}

# Một integration dùng chung: giữ nguyên method và đường dẫn, ALB chọn service theo path.
resource "aws_apigatewayv2_integration" "alb" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "HTTP_PROXY"
  integration_method     = "ANY"
  connection_type        = "VPC_LINK"
  connection_id          = aws_apigatewayv2_vpc_link.main.id
  integration_uri        = var.alb_listener_arn
  payload_format_version = "1.0"
  timeout_milliseconds   = 29000
}

locals {
  # Mỗi service 2 route: /api/<tên> (gồm /health ở dạng con) và /api/<tên>/{proxy+}.
  route_keys = toset(flatten([
    for p in var.api_paths : ["ANY /api/${p}", "ANY /api/${p}/{proxy+}"]
  ]))
}

resource "aws_apigatewayv2_route" "service" {
  for_each = local.route_keys

  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.alb.id}"
}

resource "aws_cloudwatch_log_group" "access" {
  name              = "/aws/apigateway/${var.project_name}-api"
  retention_in_days = 7
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = "$default"
  auto_deploy = true

  # Giới hạn chung để tránh bị gọi dồn làm tăng chi phí.
  default_route_settings {
    throttling_rate_limit  = var.throttling_rate_limit
    throttling_burst_limit = var.throttling_burst_limit
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.access.arn
    format = jsonencode({
      requestId          = "$context.requestId"
      ip                 = "$context.identity.sourceIp"
      requestTime        = "$context.requestTime"
      routeKey           = "$context.routeKey"
      path               = "$context.path"
      status             = "$context.status"
      responseLatency    = "$context.responseLatency"
      integrationStatus  = "$context.integrationStatus"
      integrationLatency = "$context.integrationLatency"
      integrationError   = "$context.integrationErrorMessage"
    })
  }
}
