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

## Việc cần làm (Đợt 1 — thành viên C)

Xem danh sách module dự kiến ở đầu file `terraform/main.tf`.

## Lưu ý chi phí

- RDS chạy **Single-AZ** cỡ nhỏ khi phát triển; chỉ bật Multi-AZ khi demo.
- NAT Gateway tính phí theo giờ: môi trường dev đặt Fargate ở public subnet (Security Group chỉ nhận traffic từ ALB).
- Khi không làm việc: đặt `desired_count = 0` cho ECS service và stop RDS.
- AWS Budget chỉ **cảnh báo**, không tự tắt tài nguyên. Nhận email cảnh báo thì kiểm tra Cost Explorer ngay.
- Email nhận cảnh báo của Budget không cần xác nhận, nhưng nên kiểm tra thư mục spam lần đầu.
