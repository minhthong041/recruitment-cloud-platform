terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.0"
    }
  }

  # Khi làm nhóm nên lưu state trên S3 để mọi người dùng chung (tạo bucket thủ công 1 lần):
  # backend "s3" {
  #   bucket       = "<ten-bucket-tfstate>"
  #   key          = "recruitment/terraform.tfstate"
  #   region       = "us-east-1"
  #   use_lockfile = true
  # }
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
