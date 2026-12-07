terraform {
  # >= 1.10 để dùng khóa state bằng S3 (use_lockfile), không cần bảng DynamoDB.
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }

  # State lưu trên S3 để cả nhóm dùng chung. Bucket được tạo bởi infra/bootstrap.
  # Cấu hình đọc từ backend.hcl (không commit): terraform init "-backend-config=backend.hcl"
  backend "s3" {}
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = var.project_name
      ManagedBy = "terraform"
    }
  }
}
