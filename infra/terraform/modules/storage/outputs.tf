output "bucket_arns" {
  description = "ARN các bucket theo mục đích (cv, frontend, media), dùng cho IAM Task Role"
  value       = { for purpose, bucket in aws_s3_bucket.main : purpose => bucket.arn }
}

output "bucket_names" {
  description = "Tên các bucket theo mục đích, điền vào CV_BUCKET_NAME, MEDIA_BUCKET_NAME và workflow deploy-frontend"
  value       = { for purpose, bucket in aws_s3_bucket.main : purpose => bucket.bucket }
}

output "bucket_regional_domain_names" {
  description = "Domain theo region của các bucket, dùng làm origin cho CloudFront"
  value       = { for purpose, bucket in aws_s3_bucket.main : purpose => bucket.bucket_regional_domain_name }
}
