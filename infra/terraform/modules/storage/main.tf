data "aws_caller_identity" "current" {}

locals {
  # cv: CV ứng viên (private, đọc qua Pre-signed URL)
  # media: avatar, logo (Đợt 2 cho CloudFront đọc qua OAC)
  # frontend: bản build React (việc 14 cho CloudFront đọc qua OAC)
  bucket_purposes = toset(["cv", "frontend", "media"])
}

resource "aws_s3_bucket" "main" {
  for_each = local.bucket_purposes

  # Tên bucket phải duy nhất trên toàn AWS nên gắn thêm account ID.
  bucket = "${var.project_name}-${each.key}-${data.aws_caller_identity.current.account_id}"

  # Cho phép `terraform destroy` xóa bucket kể cả khi còn file (dữ liệu dev, không phải dữ liệu thật).
  force_destroy = true

  tags = {
    Name = "${var.project_name}-${each.key}"
  }
}

# Tắt ACL: mọi object thuộc chủ bucket, quyền chỉ quản lý bằng IAM và bucket policy.
resource "aws_s3_bucket_ownership_controls" "main" {
  for_each = aws_s3_bucket.main

  bucket = each.value.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "main" {
  for_each = aws_s3_bucket.main

  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "main" {
  for_each = aws_s3_bucket.main

  bucket = each.value.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # SSE-S3, miễn phí
    }
  }
}

# CORS: trình duyệt upload thẳng lên S3 bằng Pre-signed POST nên S3 phải trả header CORS cho domain web.
# Chỉ 2 bucket nhận upload; bucket frontend chỉ CloudFront đọc nên không cần.
resource "aws_s3_bucket_cors_configuration" "upload" {
  for_each = toset(["cv", "media"])

  bucket = aws_s3_bucket.main[each.key].id

  cors_rule {
    allowed_methods = ["GET", "HEAD", "POST"]
    allowed_origins = var.cors_allowed_origins
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}
