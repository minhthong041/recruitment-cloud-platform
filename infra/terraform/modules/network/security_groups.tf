# Chuỗi truy cập: API Gateway (VPC Link) → ALB internal → ECS → RDS.
# Rule tách thành resource riêng để các SG tham chiếu nhau mà không tạo vòng lặp.
# Terraform xóa egress "cho ra tất cả" mặc định của SG, nên chiều ra phải khai báo rõ.
# Mô tả SG chỉ dùng ASCII vì AWS không nhận tiếng Việt có dấu.

locals {
  alb_port      = 80
  service_port  = 8000 # cổng container trong Dockerfile của cả 4 service
  postgres_port = 5432
}

# Khóa SG mặc định: tài nguyên quên khai báo SG sẽ không có quyền truy cập nào.
resource "aws_default_security_group" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-default-locked"
  }
}

resource "aws_security_group" "vpc_link" {
  name        = "${var.project_name}-vpc-link"
  description = "API Gateway VPC Link"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-vpc-link"
  }
}

resource "aws_security_group" "alb" {
  name        = "${var.project_name}-alb"
  description = "Internal Application Load Balancer"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-alb"
  }
}

resource "aws_security_group" "ecs" {
  name        = "${var.project_name}-ecs"
  description = "ECS Fargate services"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-ecs"
  }
}

resource "aws_security_group" "rds" {
  name        = "${var.project_name}-rds"
  description = "RDS PostgreSQL"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-rds"
  }
}

# --- VPC Link → ALB ---

resource "aws_vpc_security_group_egress_rule" "vpc_link_to_alb" {
  security_group_id            = aws_security_group.vpc_link.id
  description                  = "To internal ALB"
  ip_protocol                  = "tcp"
  from_port                    = local.alb_port
  to_port                      = local.alb_port
  referenced_security_group_id = aws_security_group.alb.id
}

resource "aws_vpc_security_group_ingress_rule" "alb_from_vpc_link" {
  security_group_id            = aws_security_group.alb.id
  description                  = "From API Gateway VPC Link"
  ip_protocol                  = "tcp"
  from_port                    = local.alb_port
  to_port                      = local.alb_port
  referenced_security_group_id = aws_security_group.vpc_link.id
}

# --- ALB → ECS ---

resource "aws_vpc_security_group_egress_rule" "alb_to_ecs" {
  security_group_id            = aws_security_group.alb.id
  description                  = "To ECS services"
  ip_protocol                  = "tcp"
  from_port                    = local.service_port
  to_port                      = local.service_port
  referenced_security_group_id = aws_security_group.ecs.id
}

resource "aws_vpc_security_group_ingress_rule" "ecs_from_alb" {
  security_group_id            = aws_security_group.ecs.id
  description                  = "From internal ALB"
  ip_protocol                  = "tcp"
  from_port                    = local.service_port
  to_port                      = local.service_port
  referenced_security_group_id = aws_security_group.alb.id
}

# --- ECS → RDS ---

resource "aws_vpc_security_group_egress_rule" "ecs_to_rds" {
  security_group_id            = aws_security_group.ecs.id
  description                  = "To RDS PostgreSQL"
  ip_protocol                  = "tcp"
  from_port                    = local.postgres_port
  to_port                      = local.postgres_port
  referenced_security_group_id = aws_security_group.rds.id
}

resource "aws_vpc_security_group_ingress_rule" "rds_from_ecs" {
  security_group_id            = aws_security_group.rds.id
  description                  = "From ECS services"
  ip_protocol                  = "tcp"
  from_port                    = local.postgres_port
  to_port                      = local.postgres_port
  referenced_security_group_id = aws_security_group.ecs.id
}

# --- ECS → AWS API (ECR, CloudWatch Logs, Secrets Manager, SQS, S3, DynamoDB) ---
# Không có NAT Gateway hay interface endpoint nên task phải ra Internet; chỉ mở HTTPS.

resource "aws_vpc_security_group_egress_rule" "ecs_https" {
  security_group_id = aws_security_group.ecs.id
  description       = "HTTPS to AWS APIs"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

# --- ECS → ECS (Service Connect) ---
# Proxy Service Connect của task gọi tới proxy của task đích ở cổng container.

resource "aws_vpc_security_group_egress_rule" "ecs_to_ecs" {
  security_group_id            = aws_security_group.ecs.id
  description                  = "To other ECS services (Service Connect)"
  ip_protocol                  = "tcp"
  from_port                    = local.service_port
  to_port                      = local.service_port
  referenced_security_group_id = aws_security_group.ecs.id
}

resource "aws_vpc_security_group_ingress_rule" "ecs_from_ecs" {
  security_group_id            = aws_security_group.ecs.id
  description                  = "From other ECS services (Service Connect)"
  ip_protocol                  = "tcp"
  from_port                    = local.service_port
  to_port                      = local.service_port
  referenced_security_group_id = aws_security_group.ecs.id
}
