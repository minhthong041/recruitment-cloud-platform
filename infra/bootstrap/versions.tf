# Bootstrap: tạo bucket S3 chứa Terraform state cho thư mục infra/terraform.
# Chạy MỘT lần duy nhất cho mỗi tài khoản AWS. State của chính thư mục này để local
# (đã được .gitignore), vì bucket chưa tồn tại thì chưa thể lưu state lên S3.

terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = var.project_name
      ManagedBy = "terraform"
      Stack     = "bootstrap"
    }
  }
}
