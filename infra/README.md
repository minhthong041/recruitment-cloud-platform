# Hạ tầng AWS (Terraform)

Toàn bộ hạ tầng được quản lý bằng Terraform để có thể dựng lên và gỡ xuống bằng một lệnh, tránh phát sinh chi phí khi không dùng.

## Yêu cầu

- Terraform >= 1.6, AWS CLI v2
- Đã cấu hình thông tin đăng nhập AWS (`aws configure` hoặc biến môi trường từ AWS Academy)

## Sử dụng

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # điền email nhận cảnh báo chi phí
terraform init
terraform plan
terraform apply
```

Gỡ toàn bộ hạ tầng (sau buổi bảo vệ, hoặc khi nghỉ dài ngày):

```bash
terraform destroy
```

## Hiện có

- AWS Budget alarm (cảnh báo khi vượt 80% và dự báo vượt 100%)
- ECR repository cho 4 service

## Việc cần làm (Đợt 1 — thành viên C)

Xem danh sách module dự kiến ở đầu file `terraform/main.tf`.

## Lưu ý chi phí

- RDS chạy **Single-AZ** cỡ nhỏ khi phát triển; chỉ bật Multi-AZ khi demo.
- NAT Gateway tính phí theo giờ: môi trường dev có thể đặt Fargate ở public subnet (Security Group chỉ nhận traffic từ ALB).
- Khi không làm việc: đặt `desired_count = 0` cho ECS service và stop RDS.
- Nếu dùng AWS Academy Learner Lab: không tự tạo IAM role được, phải dùng `LabRole` có sẵn.
