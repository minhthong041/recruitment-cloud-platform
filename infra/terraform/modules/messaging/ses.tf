# SES đang ở sandbox: cả địa chỉ gửi lẫn địa chỉ nhận đều phải xác minh.
# Sau apply, AWS gửi email có link xác minh tới từng địa chỉ (link hết hạn sau 24 giờ).

locals {
  # Gộp địa chỉ gửi và nhận, bỏ trùng.
  ses_emails = toset(concat([var.ses_sender_email], var.ses_recipient_emails))
}

resource "aws_sesv2_email_identity" "email" {
  for_each = local.ses_emails

  email_identity = each.value
}
