# Tên miền riêng cho web (tùy chọn). Để trống var.domain_name thì chỉ dùng domain *.cloudfront.net như trước.
#
# Route 53 giữ DNS của tên miền; ACM cấp chứng chỉ ở us-east-1 (CloudFront chỉ nhận chứng chỉ ở vùng này).
# Lần đầu cần apply hai bước vì chứng chỉ chỉ được cấp sau khi nhà đăng ký trỏ nameserver sang Route 53;
# các bước xem infra/README.md, mục "Tên miền riêng".

locals {
  custom_domain = var.domain_name != ""
  aliases       = local.custom_domain ? [var.domain_name, "www.${var.domain_name}"] : []
}

resource "aws_route53_zone" "main" {
  count = local.custom_domain ? 1 : 0

  name    = var.domain_name
  comment = "DNS cho web ${var.project_name}"
}

resource "aws_acm_certificate" "main" {
  count = local.custom_domain ? 1 : 0

  region                    = "us-east-1"
  domain_name               = var.domain_name
  subject_alternative_names = ["www.${var.domain_name}"]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "cert_validation" {
  for_each = {
    for dvo in(local.custom_domain ? aws_acm_certificate.main[0].domain_validation_options : []) :
    dvo.domain_name => {
      name   = dvo.resource_record_name
      type   = dvo.resource_record_type
      record = dvo.resource_record_value
    }
  }

  zone_id         = aws_route53_zone.main[0].zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 300
  allow_overwrite = true
}

# Chờ ACM cấp chứng chỉ; chỉ xong khi nameserver của tên miền đã trỏ về Route 53.
resource "aws_acm_certificate_validation" "main" {
  count = local.custom_domain ? 1 : 0

  region                  = "us-east-1"
  certificate_arn         = aws_acm_certificate.main[0].arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# Bản ghi alias A và AAAA cho tên miền chính và www, trỏ tới distribution.
resource "aws_route53_record" "web" {
  for_each = {
    for pair in setproduct(local.aliases, ["A", "AAAA"]) : "${pair[0]}-${pair[1]}" => {
      name = pair[0]
      type = pair[1]
    }
  }

  zone_id = aws_route53_zone.main[0].zone_id
  name    = each.value.name
  type    = each.value.type

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}
