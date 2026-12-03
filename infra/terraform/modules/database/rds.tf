# Một instance PostgreSQL dùng chung cho 3 service; mỗi service có database và user riêng
# (user_db, job_db, application_db) do task db-init (db_init.tf) tạo.

resource "aws_db_subnet_group" "main" {
  name       = "${var.project_name}-db"
  subnet_ids = var.private_subnet_ids

  tags = {
    Name = "${var.project_name}-db"
  }
}

resource "aws_db_instance" "postgres" {
  identifier     = "${var.project_name}-postgres"
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  # Mật khẩu master do RDS sinh và lưu trong Secrets Manager; không nằm trong state.
  username                    = "dbadmin"
  manage_master_user_password = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [var.rds_security_group_id]
  publicly_accessible    = false
  multi_az               = false

  # Môi trường đồ án: giữ chi phí thấp và cho phép destroy nhanh.
  backup_retention_period      = 1
  skip_final_snapshot          = true
  deletion_protection          = false
  apply_immediately            = true
  performance_insights_enabled = false

  tags = {
    Name = "${var.project_name}-postgres"
  }
}
