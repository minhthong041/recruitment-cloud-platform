# Báo cáo chi phí AWS

Số liệu lấy từ Cost Explorer ngày **11/12/2026**, kỳ 3/12 đến 10/12/2026 (hạ tầng được dựng lần đầu ngày 3/12).
Tháng 12 còn là số tạm tính và ngày 10/12 có thể chưa đủ. Lấy lại số khi kết thúc Đợt 3 và trước buổi bảo vệ.

**Đã dùng 9,48 USD trong 8 ngày. Credit của AWS trả toàn bộ, nhóm chưa phải trả tiền.**

## Theo dịch vụ

| Dịch vụ | USD | Tỷ lệ | Lượng dùng |
|---|---:|---:|---|
| RDS PostgreSQL | 4,66 | 49% | 162 giờ `db.t4g.micro` (4,05) và ổ gp3 20 GB (0,61) |
| ALB | 3,05 | 32% | 121 giờ |
| Public IPv4 | 0,59 | 6% | 119 giờ IP của các task Fargate |
| ECS Fargate | 0,57 | 6% | 29 vCPU-giờ và 59 GB-giờ, gần như toàn bộ là Spot |
| Secrets Manager | 0,52 | 5% | 7 secret |
| Cost Explorer | 0,07 | 1% | 7 lần gọi API, mỗi lần 0,01 |
| ECR, S3 | 0,01 | 0% | Image và file |
| CloudFront, API Gateway, Lambda, DynamoDB, Cognito, CloudWatch | gần 0 | 0% | Trong gói miễn phí hoặc quá ít |
| **Tổng** | **9,48** | | |

SQS, SES và hai Lambda thông báo mới tạo ở Đợt 3, chưa phát sinh chi phí đáng kể.

Tài khoản còn 1,66 USD phí ổ đĩa EBS từ 1/11 đến 6/11. Khoản này có trước commit đầu tiên của repo (20/11) nên
không tính vào đồ án.

## Theo ngày

| Ngày | USD | Giờ RDS | Giờ ALB | Giờ IPv4 |
|---|---:|---:|---:|---:|
| 3/12 | 0,31 | 10 | 0 | 0 |
| 4/12 | 0,74 | 24 | 0 | 0 |
| 5/12 | 1,11 | 23 | 14 | 3 |
| 6/12 | 1,45 | 24 | 24 | 0 |
| 7/12 | 1,37 | 24 | 24 | 0 |
| 8/12 | 2,15 | 24 | 24 | 77 |
| 9/12 | 1,69 | 24 | 24 | 31 |
| 10/12 | 0,67 | 10 | 11 | 8 |

Ngày 6/12 và 7/12 gần như không chạy service mà vẫn tốn khoảng 1,4 USD mỗi ngày, vì RDS và ALB tính tiền theo giờ
dù không có ai dùng. Bốn service chỉ chạy khoảng 30 giờ (119 giờ IPv4 chia 4 task), trong khi ALB chạy 121 giờ.

## Nếu giữ nguyên cả tháng

Ước tính theo đơn giá thực trả ở trên, 730 giờ mỗi tháng, chưa tính lượng request:

| Khoản (USD/tháng) | Chạy 24/7 | 0 task, RDS bật | 0 task, RDS dừng |
|---|---:|---:|---:|
| RDS (máy + 20 GB ổ đĩa) | 21,0 | 21,0 | 2,8 |
| ALB | 18,4 | 18,4 | 18,4 |
| 4 public IPv4 | 14,6 | 0 | 0 |
| 4 task Fargate Spot | 14,1 | 0 | 0 |
| 7 secret | 2,8 | 2,8 | 2,8 |
| **Tổng** | **70,9** | **42,2** | **24,0** |

Bảng tính với 1 task mỗi service. Khi tải cao, Auto Scaling có thể đưa job-service và application-service lên 3 task mỗi service.
Mỗi task thêm tốn khoảng 0,01 USD/giờ (Fargate Spot và public IPv4), tức thêm nhiều nhất khoảng 0,04 USD/giờ cho 4 task.

Ngân sách đang đặt là 20 USD/tháng. **Kể cả khi đã tắt hết service và dừng RDS, ALB vẫn làm chi phí vượt mức này.**

## Có thể cắt gì

| Việc | Tiết kiệm | Đánh đổi |
|---|---|---|
| Dừng RDS khi không làm việc | 0,60 USD/ngày | Bật lại mất vài phút; AWS tự bật lại sau 7 ngày; deploy cần RDS đang chạy |
| Đưa service về 0 task (`services_enabled=false`) | 0,95 USD/ngày | Web không gọi được API của 4 service |
| Gỡ ALB khi nghỉ dài | 0,60 USD/ngày | Phải sửa Terraform để bật/tắt riêng ALB, hiện chưa có |
| `terraform destroy` khi nghỉ nhiều ngày | Gần như toàn bộ | **Mất dữ liệu**: RDS không giữ snapshot cuối, tài khoản Cognito và file trong S3 cũng bị xóa |

Những khoản đã tiết kiệm nhờ thiết kế: không dùng NAT Gateway, Fargate Spot thay vì on-demand, RDS Single-AZ cỡ nhỏ,
S3 và DynamoDB đi qua gateway endpoint miễn phí, log chỉ giữ 7 ngày.

Đề xuất: sau mỗi buổi làm việc đưa service về 0 task và dừng RDS. Chỉ bật đủ 4 service khi test chung hoặc demo;
mỗi giờ bật đủ, toàn hệ thống (RDS, ALB, Fargate, IPv4) tốn khoảng 0,09 USD.

## Lưu ý

- **Cảnh báo ngân sách tính theo mức dùng thật, không trừ credit.** Budget `recruitment-monthly` đặt `include_credit = false`, vì
  nếu trừ credit thì chi phí luôn là 0 USD và cảnh báo thực tế (50%, 80%) lẫn dự báo (100%) không bao giờ gửi. Cấu hình này có
  hiệu lực từ lần `terraform apply` của việc 47. Mức dùng tháng 12 đã quanh 50% ngân sách, nên email cảnh báo có thể đến ngay sau đó.
- Tài khoản đang ở gói AWS Free: còn khoảng 178 USD credit, hết hạn ngày **24/3/2027**.
- Cost Explorer cập nhật chậm khoảng một ngày.

## Lấy lại số liệu

Mỗi lần gọi tốn 0,01 USD. `End` là ngày không được tính vào kết quả.

```bash
aws ce get-cost-and-usage --region us-east-1 \
  --time-period Start=2026-12-03,End=2026-12-11 \
  --granularity DAILY --metrics UnblendedCost UsageQuantity \
  --group-by Type=DIMENSION,Key=SERVICE Type=DIMENSION,Key=USAGE_TYPE \
  --filter '{"Dimensions":{"Key":"RECORD_TYPE","Values":["Usage"]}}'
```

Phải lọc `RECORD_TYPE = Usage`, nếu không credit sẽ trừ hết và kết quả bằng 0.
