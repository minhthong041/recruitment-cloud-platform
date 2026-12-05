# Hạ tầng AWS (Terraform)

Toàn bộ hạ tầng được quản lý bằng Terraform để có thể dựng lên và gỡ xuống bằng một lệnh, tránh phát sinh chi phí khi không dùng.

| Thư mục | Nội dung | State |
|---|---|---|
| `bootstrap/` | Bucket S3 chứa Terraform state. Chạy **một lần** cho mỗi tài khoản AWS | Local (không commit) |
| `terraform/` | Toàn bộ hạ tầng của dự án | S3 (bucket do `bootstrap/` tạo), khóa bằng `use_lockfile` |

## Yêu cầu

- Terraform >= 1.10, AWS CLI v2:
  ```powershell
  winget install Hashicorp.Terraform
  winget install Amazon.AWSCLI
  ```
- Tài khoản AWS cá nhân, đăng nhập CLI bằng IAM Identity Center (không dùng access key của root):
  ```powershell
  aws configure sso          # đặt tên profile, ví dụ: recruitment
  $env:AWS_PROFILE = "recruitment"
  aws sts get-caller-identity
  ```

## Lần đầu: tạo bucket state (chỉ thành viên C, một lần)

```powershell
cd infra/bootstrap
terraform init
terraform plan
terraform apply
terraform output -raw backend_hcl | Out-File -Encoding ascii ../terraform/backend.hcl
```

Bucket có `prevent_destroy`, bật versioning, mã hóa và chặn truy cập public. State của `bootstrap/` nằm trên máy người chạy;
nếu mất, bucket vẫn còn và có thể `terraform import` lại.

## Sử dụng hằng ngày

```powershell
cd infra/terraform
Copy-Item terraform.tfvars.example terraform.tfvars   # điền email nhận cảnh báo chi phí
terraform init "-backend-config=backend.hcl"            # lần đầu, hoặc khi đổi provider (PowerShell cần dấu nháy)
terraform plan
terraform apply                                         # chỉ sau khi đã xem plan
```

Mỗi thay đổi hạ tầng đi qua một nhánh `infra/...` và một PR có dán kết quả `terraform plan`.
`terraform.tfvars` và `backend.hcl` đã được `.gitignore`; file `.terraform.lock.hcl` thì **phải commit** để cả nhóm dùng cùng phiên bản provider.

Gỡ toàn bộ hạ tầng (sau buổi bảo vệ, hoặc khi nghỉ dài ngày):

```powershell
terraform destroy
```

`destroy` không xóa bucket state. Muốn xóa hẳn: làm rỗng bucket rồi bỏ `prevent_destroy` trong `bootstrap/main.tf`.

## Hiện có

- Bucket S3 chứa state (thư mục `bootstrap/`)
- AWS Budget: báo khi chi phí thực tế vượt 50%, 80% và khi dự báo vượt 100% ngân sách tháng (mặc định 20 USD)
- ECR repository cho 4 service
- Mạng (`terraform/modules/network`): VPC `10.0.0.0/16` trên 2 AZ, không NAT Gateway, gateway endpoint S3 và DynamoDB (miễn phí)

| Subnet | CIDR | Chứa | Ra Internet |
|---|---|---|---|
| public (2 AZ) | `10.0.0.0/24`, `10.0.1.0/24` | Fargate task (`assign_public_ip = true`) | Qua Internet Gateway |
| private (2 AZ) | `10.0.10.0/24`, `10.0.11.0/24` | ALB internal, VPC Link, RDS | Không |

| Security Group | Chiều vào | Chiều ra |
|---|---|---|
| `recruitment-vpc-link` | Không | ALB:80 |
| `recruitment-alb` | 80 từ VPC Link | ECS:8000 |
| `recruitment-ecs` | 8000 từ ALB | RDS:5432, HTTPS 443 ra Internet (gọi API của AWS) |
| `recruitment-rds` | 5432 từ ECS | Không |

Đánh đổi: Fargate nằm ở subnet public nên mỗi task có public IP và chỉ được bảo vệ bằng Security Group; đổi lại không tốn tiền NAT Gateway.

### Lưu trữ dữ liệu

- **RDS PostgreSQL 16** (`terraform/modules/database/rds.tf`): `db.t4g.micro`, Single-AZ, gp3 20 GB mã hóa, subnet private, không public.
  Mật khẩu master do RDS tự sinh và lưu ở Secrets Manager (`manage_master_user_password`).
- **DynamoDB** (`dynamodb.tf`): `notifications` (GSI `unread-index`) và `recommendation-events`, on-demand, TTL `expires_at`.
  Thiết kế bảng: `docs/db/notification-db.md`, `docs/db/recommendation-db.md`.
- **S3** (`terraform/modules/storage`): `recruitment-{cv,frontend,media}-<account_id>`, chặn truy cập public, mã hóa SSE-S3.
- **ECS cluster** (`terraform/modules/compute`): `recruitment-cluster`, hiện chỉ dùng cho task db-init.

Mỗi service dùng một database và user riêng trên cùng instance RDS (database-per-service):

| Service | Database | User | Secret (Secrets Manager) |
|---|---|---|---|
| user-service | `user_db` | `user_service` | `recruitment/db/user-service` |
| job-service | `job_db` | `job_service` | `recruitment/db/job-service` |
| application-service | `application_db` | `application_service` | `recruitment/db/application-service` |

Secret có các key `username`, `password`, `host`, `port`, `dbname` (điền vào `DB_*` của Django) và `url`
(`postgresql+asyncpg://...`, điền vào `DATABASE_URL` của application-service). ARN lấy từ output `database.db_secret_arns`.

### Task db-init

RDS ở subnet private nên không chạy `psql` từ máy cá nhân được. Task ECS Fargate `recruitment-db-init` (image `postgres:16-alpine`)
chạy trong VPC, tạo user, database và đặt mật khẩu theo `terraform/modules/database/db_init.sql.tftpl`. SQL viết để chạy lại không lỗi.

- `terraform apply` tự chạy task (qua `terraform_data.db_init`) lần đầu và khi task definition hoặc mật khẩu đổi,
  nên máy chạy apply **cần AWS CLI v2** và cùng profile với Terraform (`$env:AWS_PROFILE`).
  Script chạy bằng PowerShell trên Windows, `/bin/sh` trên macOS/Linux.
- Apply chờ task dừng (thường 1–2 phút) rồi kiểm tra exit code: task lỗi thì apply báo lỗi kèm lệnh xem log.
  Xem log khi cần:
  ```powershell
  aws logs tail /ecs/recruitment/db-init --since 30m
  ```
  Đúng khi có đủ 3 lượt `CREATE ROLE` → `ALTER ROLE` → `GRANT ROLE` → `CREATE DATABASE` → `REVOKE` và không có `ERROR`.
- Chạy lại thủ công: `terraform apply "-replace=module.database.terraform_data.db_init"`.

### Xác thực (Cognito)

`terraform/modules/auth`: User Pool `recruitment-users` (gói Lite, miễn phí tới 10.000 MAU), đăng nhập bằng email + mật khẩu,
xác minh email bằng mã (Cognito tự gửi, tối đa 50 email/ngày).

- **Group** `candidate`, `employer`: vai trò gốc, xuất hiện trong claim `cognito:groups` của ID token.
- **Thuộc tính `custom:role`**: vai trò người dùng chọn lúc đăng ký, **không sửa được** sau đó.
  Đợt 2: Lambda Pre Sign-up từ chối đăng ký nếu giá trị không phải `candidate`/`employer`
  (tài khoản sai vai trò sẽ kẹt mãi vì không sửa được); Lambda Post-Confirmation đọc thuộc tính này để gán group.
  Custom attribute không đổi tên hay xóa được: muốn đổi phải tạo lại User Pool (mất toàn bộ tài khoản).
- **Đổi email**: email cũ giữ nguyên cho tới khi người dùng nhập mã gửi tới email mới
  (`attributes_require_verification_before_update`), nên claim `email` luôn là email đã xác minh.
- **App client** `recruitment-frontend`: public client cho SPA (không secret), đăng nhập bằng SRP;
  ID/access token 60 phút, refresh token 30 ngày.

Giá trị cho frontend và JWT Authorizer:

```powershell
terraform output auth
```

| Output | Dùng cho |
|---|---|
| `user_pool_id` | `VITE_COGNITO_USER_POOL_ID` |
| `app_client_id` | `VITE_COGNITO_CLIENT_ID`, `aud` của JWT Authorizer |
| `issuer_url` | `issuer` của JWT Authorizer (Đợt 2) |
| `region` | `VITE_AWS_REGION` |

## Việc cần làm (Đợt 1 — thành viên C)

Xem danh sách module dự kiến ở đầu file `terraform/main.tf`.

## Lưu ý chi phí

- RDS chạy **Single-AZ** cỡ nhỏ khi phát triển; chỉ bật Multi-AZ khi demo. Ước tính khoảng 15 USD/tháng, cộng 4 secret khoảng 1,6 USD/tháng.
- Stop RDS khi nghỉ vài ngày: AWS tự bật lại sau 7 ngày, nên nghỉ lâu hơn thì `terraform destroy`.
- NAT Gateway tính phí theo giờ: môi trường dev đặt Fargate ở public subnet (Security Group chỉ nhận traffic từ ALB).
- Khi không làm việc: đặt `desired_count = 0` cho ECS service và stop RDS.
- AWS Budget chỉ **cảnh báo**, không tự tắt tài nguyên. Nhận email cảnh báo thì kiểm tra Cost Explorer ngay.
- Email nhận cảnh báo của Budget không cần xác nhận, nhưng nên kiểm tra thư mục spam lần đầu.
