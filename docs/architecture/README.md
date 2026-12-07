# Kiến trúc

Sơ đồ kiến trúc AWS (draw.io + ảnh `.png` xuất ra để đưa vào báo cáo).

- `v1`: tuần 1, sơ đồ thiết kế ban đầu.
- `v2`: cuối Đợt 3, cập nhật theo hạ tầng thực tế.
- Bản cuối: dùng cho báo cáo và slide bảo vệ.

## v1

![Kiến trúc AWS v1](architecture-v1.drawio.png)

| File | Nội dung |
|---|---|
| [architecture-v1.drawio](architecture-v1.drawio) | Bản gốc, mở bằng draw.io (desktop hoặc app.diagrams.net) để sửa |
| [architecture-v1.drawio.png](architecture-v1.drawio.png) | Ảnh xuất cho báo cáo; có nhúng XML nên mở lại trong draw.io vẫn sửa được |

Sơ đồ bám theo [project_overview.md](../project_overview.md) và module `infra/terraform/modules/network`:

- Fargate chạy ở **public subnet** (có public IP, không NAT Gateway); ALB internal, VPC Link và RDS ở **private subnet**.
- Fargate gọi S3 và DynamoDB qua gateway endpoint, không đi qua Internet; các dịch vụ còn lại (ECR, Secrets Manager, CloudWatch) qua Internet Gateway, cổng 443.
- Trình duyệt upload CV và ảnh thẳng lên S3 bằng Pre-signed POST, không đi qua API Gateway.
- Hai bucket tách riêng: **CV** (private, pre-signed URL) và **ảnh** avatar/logo (chỉ CloudFront đọc qua OAC). Bucket thứ ba chứa bản build frontend.
- 3 Lambda trigger của Cognito (Pre Sign-up, Post-Confirmation, Pre Token Generation) nằm ngoài VPC, không ghi database.
- Notification tách 2 Lambda dùng chung code: `notification-worker` (SQS → DynamoDB + SES) và `notification-api` (API Gateway → chỉ đọc/đánh dấu đã đọc), mỗi hàm một IAM role.
- Security Group xếp chuỗi VPC Link → ALB → ECS (8000) → RDS (5432), nên task có public IP cũng không bị gọi thẳng.
- Mười bước đánh số trong sơ đồ được giải thích ở khung bên phải.

Sửa sơ đồ: mở file `.drawio`, chỉnh xong thì xuất lại PNG (File → Export as → PNG, bật *Include a copy of my diagram*), hoặc dùng CLI:

```bash
draw.io -x -f png -e -b 10 -o docs/architecture/architecture-v1.drawio.png docs/architecture/architecture-v1.drawio
```
