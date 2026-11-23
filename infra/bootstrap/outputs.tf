output "state_bucket_name" {
  description = "Tên bucket chứa Terraform state"
  value       = aws_s3_bucket.tfstate.bucket
}

output "backend_hcl" {
  description = "Nội dung file infra/terraform/backend.hcl (chép nguyên văn)"
  value       = <<-EOT
    bucket       = "${aws_s3_bucket.tfstate.bucket}"
    key          = "recruitment/terraform.tfstate"
    region       = "${var.aws_region}"
    use_lockfile = true
    encrypt      = true
  EOT
}
