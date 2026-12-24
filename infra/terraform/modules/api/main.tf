# API Gateway HTTP API là cửa vào công khai duy nhất của backend.
# Request /api/<tên>/... đi qua VPC Link tới ALB internal, ALB chia tiếp theo đường dẫn tới service ECS.
# Mặc định mọi route cần ID token Cognito (JWT Authorizer); route công khai lấy theo OpenAPI trong routes.json.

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

# Kiểm tra token Cognito (aud = app client id); frontend gửi ID token. Access token không có aud thì API Gateway
# kiểm client_id nên vẫn qua được, nhưng thiếu claim "groups" nên API yêu cầu vai trò trả 403.
resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.main.id
  name             = "cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    issuer   = var.jwt_issuer
    audience = [var.jwt_audience]
  }
}

locals {
  # Header danh tính service đọc. Service không tự kiểm JWT mà tin các header này.
  # x-user-groups lấy từ claim "groups" do Pre Token Generation trigger thêm (modules/auth/lambda.tf),
  # vì API Gateway không đọc được claim có dấu hai chấm ("cognito:groups"). Giá trị dạng
  # "candidate" hoặc "candidate,employer".
  user_header_claims = {
    "x-user-sub"    = "sub"
    "x-user-email"  = "email"
    "x-user-groups" = "groups"
  }

  # Header vẫn phải xóa ở mọi route để client không tự gửi giả.
  user_headers_to_remove = ["x-user-sub", "x-user-email", "x-user-groups"]

  integration_common = {
    integration_type       = "HTTP_PROXY"
    integration_method     = "ANY"
    connection_type        = "VPC_LINK"
    payload_format_version = "1.0"
    timeout_milliseconds   = 29000
  }
}

# Route cần đăng nhập: ghi đè header bằng claims của token, client có tự gửi cũng bị thay.
resource "aws_apigatewayv2_integration" "alb_auth" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = local.integration_common.integration_type
  integration_method     = local.integration_common.integration_method
  connection_type        = local.integration_common.connection_type
  connection_id          = aws_apigatewayv2_vpc_link.main.id
  integration_uri        = var.alb_listener_arn
  payload_format_version = local.integration_common.payload_format_version
  timeout_milliseconds   = local.integration_common.timeout_milliseconds

  request_parameters = {
    for header, claim in local.user_header_claims :
    "overwrite:header.${header}" => "$context.authorizer.claims.${claim}"
  }
}

# Route công khai: xóa header danh tính để client không giả được người dùng.
resource "aws_apigatewayv2_integration" "alb_public" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = local.integration_common.integration_type
  integration_method     = local.integration_common.integration_method
  connection_type        = local.integration_common.connection_type
  connection_id          = aws_apigatewayv2_vpc_link.main.id
  integration_uri        = var.alb_listener_arn
  payload_format_version = local.integration_common.payload_format_version
  timeout_milliseconds   = local.integration_common.timeout_milliseconds

  request_parameters = {
    for header in local.user_headers_to_remove : "remove:header.${header}" => "''"
  }
}

# Integration cũ (chưa có xác thực) trở thành integration công khai, giữ nguyên ID.
moved {
  from = aws_apigatewayv2_integration.alb
  to   = aws_apigatewayv2_integration.alb_public
}

# Notification Service là Lambda, gọi thẳng không qua VPC Link. Payload 2.0: Lambda đọc người gọi
# từ requestContext.authorizer.jwt.claims.sub nên không cần ghi đè header x-user-*.
resource "aws_apigatewayv2_integration" "notification" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = var.notification_lambda_invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}

# Chỉ API này, và chỉ các route /api/notifications, được gọi Lambda.
resource "aws_lambda_permission" "notification" {
  statement_id  = "AllowApiGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = var.notification_lambda_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*/api/notifications*"
}

locals {
  routes = jsondecode(file("${path.module}/routes.json"))

  # Mỗi service 2 route mặc định: /api/<tên> và /api/<tên>/{proxy+}, đều cần đăng nhập.
  # "protected": đường dẫn cố định trùng chỗ biến của một route công khai (ví dụ /api/jobs/mine và
  # GET /api/jobs/{id}); khai báo riêng để không bị route công khai khớp trước. Xem test_routes.py.
  route_keys = toset(concat(
    flatten([for p in concat(tolist(var.api_paths), ["notifications"]) : ["ANY /api/${p}", "ANY /api/${p}/{proxy+}"]]),
    local.routes.protected,
  ))

  public_route_keys = toset(local.routes.public)

  # Route của Notification Service đi tới Lambda, các route còn lại đi tới ALB.
  notification_prefix = " /api/notifications"
}

resource "aws_apigatewayv2_route" "service" {
  for_each = local.route_keys

  api_id             = aws_apigatewayv2_api.main.id
  route_key          = each.key
  target             = "integrations/${strcontains(each.key, local.notification_prefix) ? aws_apigatewayv2_integration.notification.id : aws_apigatewayv2_integration.alb_auth.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

# Route công khai theo OpenAPI (security: []), cụ thể hơn route mặc định nên được chọn trước.
resource "aws_apigatewayv2_route" "public" {
  for_each = local.public_route_keys

  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.key
  target    = "integrations/${strcontains(each.key, local.notification_prefix) ? aws_apigatewayv2_integration.notification.id : aws_apigatewayv2_integration.alb_public.id}"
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
