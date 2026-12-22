data "aws_region" "current" {}

# Đăng nhập bằng email + mật khẩu. Vai trò gốc nằm ở group candidate/employer/admin;
# Lambda Post-Confirmation đọc custom:role lúc đăng ký để gán group (lambda.tf).
resource "aws_cognito_user_pool" "main" {
  name = "${var.project_name}-users"

  # Lite: đủ đăng nhập email/mật khẩu, miễn phí 10.000 MAU; Essentials là mặc định nhưng đắt hơn.
  user_pool_tier = "LITE"

  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  username_configuration {
    case_sensitive = false
  }

  # Đổi email: giữ email cũ cho tới khi người dùng nhập mã xác minh gửi tới email mới.
  # Không có khối này thì email mới được ghi ngay với email_verified = false.
  user_attribute_update_settings {
    attributes_require_verification_before_update = ["email"]
  }

  password_policy {
    minimum_length                   = 8
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # Email do Cognito gửi (giới hạn 50 email/ngày, đủ cho dev). Đợt 3 có thể chuyển sang SES.
  email_configuration {
    email_sending_account = "COGNITO_DEFAULT"
  }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
  }

  # Vai trò người dùng chọn lúc đăng ký: "candidate" hoặc "employer".
  # mutable = false: chỉ ghi được lúc đăng ký, người dùng không tự đổi sau đó.
  # Lưu ý: custom attribute không sửa hay xóa được sau khi tạo (phải tạo lại cả User Pool).
  schema {
    name                     = "role"
    attribute_data_type      = "String"
    mutable                  = false
    required                 = false
    developer_only_attribute = false

    string_attribute_constraints {
      min_length = 1
      max_length = 20
    }
  }

  # Trigger ở lambda.tf. Pre Token Generation dùng event V1_0: gói Lite chỉ hỗ trợ V1 (sửa được ID token,
  # đủ vì frontend gửi ID token). Khai báo rõ phiên bản để plan không lệch với giá trị AWS trả về.
  lambda_config {
    pre_sign_up       = aws_lambda_function.trigger["pre_sign_up"].arn
    post_confirmation = aws_lambda_function.trigger["post_confirmation"].arn

    pre_token_generation_config {
      lambda_arn     = aws_lambda_function.trigger["pre_token_generation"].arn
      lambda_version = "V1_0"
    }
  }

  # Môi trường đồ án: cho phép terraform destroy.
  deletion_protection = "INACTIVE"
}

resource "aws_cognito_user_group" "role" {
  for_each = {
    candidate = "Ung vien tim viec"
    employer  = "Nha tuyen dung"
    # Không tự đăng ký được: Pre Sign-up chỉ nhận candidate/employer. Cách tạo: infra/README.md.
    admin = "Quan tri vien"
  }

  user_pool_id = aws_cognito_user_pool.main.id
  name         = each.key
  description  = each.value
}

# App client cho frontend (SPA chạy trên trình duyệt): public client, không có secret.
resource "aws_cognito_user_pool_client" "frontend" {
  name         = "${var.project_name}-frontend"
  user_pool_id = aws_cognito_user_pool.main.id

  generate_secret = false

  # SRP: mật khẩu không gửi thẳng qua mạng. Không bật USER_PASSWORD_AUTH.
  explicit_auth_flows = [
    "ALLOW_USER_SRP_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
  ]

  # Không tiết lộ email đã đăng ký hay chưa khi đăng nhập sai.
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  # JWT Authorizer chỉ kiểm chữ ký và hạn, không biết token đã bị thu hồi: sau khi đăng xuất, ID/access token đã cấp
  # vẫn gọi được API tới khi hết hạn. Hạn ngắn giới hạn khoảng đó; Amplify tự làm mới bằng refresh token
  # (refresh token bị thu hồi khi đăng xuất nhờ enable_token_revocation).
  id_token_validity      = 15
  access_token_validity  = 15
  refresh_token_validity = 30

  token_validity_units {
    id_token      = "minutes"
    access_token  = "minutes"
    refresh_token = "days"
  }

  read_attributes  = ["email", "email_verified", "custom:role"]
  write_attributes = ["email", "custom:role"]
}
