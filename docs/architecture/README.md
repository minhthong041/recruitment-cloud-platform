# Kiến trúc

Sơ đồ kiến trúc AWS (draw.io + ảnh `.png` xuất ra để đưa vào báo cáo).

- `v1`: tuần 1, sơ đồ thiết kế ban đầu.
- `v2`: Đợt 3, cập nhật theo hạ tầng thực tế.
- **Bản cuối** (`architecture-final`): Đợt 4, khớp với Terraform hiện tại. **Dùng bản này** cho báo cáo và slide bảo vệ.

## Bản cuối

![Kiến trúc AWS bản cuối](architecture-final.drawio.png)

Bản gốc: [architecture-final.drawio](architecture-final.drawio). Ảnh: [architecture-final.drawio.png](architecture-final.drawio.png).

Khác với v2:

- **Tên miền riêng** (PR 72): Route 53 trỏ `jobstream.cv` về CloudFront bằng bản ghi alias, ACM cấp chứng chỉ TLS ở `us-east-1`.
- **Auto Scaling**: Job và Application Service tự chạy từ 1 đến 3 task để giữ CPU trung bình quanh 60%. User và Recommendation
  Service giữ 1 task. Số liệu đo thật: [load-test.md](../load-test.md).
- **Giám sát vẽ thành luồng riêng**: CloudWatch (log, Dashboard, 7 Alarm) gửi cảnh báo qua SNS tới email của nhóm, và cấp số liệu
  CPU cho Auto Scaling.

Tên trong sơ đồ bỏ tiền tố `recruitment-` cho gọn, ví dụ `notification-consumer` là Lambda `recruitment-notification-consumer`.

## v2

![Kiến trúc AWS v2](architecture-v2.drawio.png)

Bản gốc: [architecture-v2.drawio](architecture-v2.drawio). Ảnh: [architecture-v2.drawio.png](architecture-v2.drawio.png).

Khác với v1:

- **CloudFront là cửa vào duy nhất** của web: `/` tới S3 frontend, `/media/*` tới bucket ảnh (OAC), `/api/*` tới API Gateway.
  Trình duyệt không gọi thẳng API Gateway nên không cần CORS cho API. Upload vẫn đi thẳng lên S3.
- **ECS Service Connect**: service gọi nhau bằng `http://<tên>-service:8000`, không qua ALB. API nội bộ (`/api/<tên>/internal`)
  cần header `X-Internal-Token` và bị ALB trả 404 nếu gọi từ ngoài.
- **Fargate Spot**, mỗi service một task. Auto Scaling để Đợt 4 nên đã bỏ khỏi sơ đồ.
- **Thông báo** đã dựng trên AWS (PR 45): SQS `application-events` (nhận 3 lần vẫn lỗi thì sang DLQ) → Lambda `notification-consumer` →
  DynamoDB và SES (đang ở sandbox). API Gateway gọi thẳng Lambda `notification-api`.
- **CI/CD**: GitHub Actions vào AWS qua OIDC, không lưu access key.
- **Giám sát**: CloudWatch giữ log 7 ngày, có một Dashboard và 7 Alarm (5xx, độ trễ p95, CPU của 4 service, DLQ) gửi email qua SNS.
  Cách xem: [infra/README.md](../../infra/README.md), mục Giám sát.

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
draw.io -x -f png -e -b 10 -o docs/architecture/architecture-final.drawio.png docs/architecture/architecture-final.drawio
```
