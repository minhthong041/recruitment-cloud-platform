# Load test

Mục tiêu: thấy ECS Auto Scaling tự thêm task khi có tải và bớt task khi hết tải, kèm số liệu p95 và tỉ lệ lỗi cho báo cáo.

| API | Kịch bản | Trạng thái |
|---|---|---|
| `GET /api/jobs` (công khai, chỉ đọc) | [`load-test/search-jobs.js`](../load-test/search-jobs.js) | Có kịch bản, **chưa chạy trên AWS** |
| `POST /api/applications` (cần token, ghi dữ liệu) | Chưa có | Xem [Phần nộp hồ sơ](#phần-nộp-hồ-sơ) |

## Kịch bản tìm kiếm

Số request mỗi giây tăng dần tới đỉnh, giữ một lúc rồi dừng. Mỗi request chọn ngẫu nhiên một kiểu: danh sách mới nhất, từ khóa,
bộ lọc, từ khóa kèm bộ lọc. k6 in p95 riêng cho từng kiểu.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `BASE_URL` | `http://localhost:8002` | Địa chỉ web (CloudFront) hoặc job-service ở local |
| `PEAK_RPS` | `30` | Số request mỗi giây lúc cao nhất |
| `RAMP` | `2m` | Thời gian tăng từ 1 lên đỉnh |
| `HOLD` | `10m` | Thời gian giữ đỉnh |

Giữ đỉnh 10 phút vì Auto Scaling cần CPU trên 60% trong khoảng 3 phút mới thêm task, rồi task mới mất thêm 1 đến 2 phút để nhận
request. Trước khi bắn tải, kịch bản gọi thử từng truy vấn và dừng nếu có truy vấn lỗi hoặc không ra tin nào.

k6 báo không đạt khi p95 từ 2 giây, lỗi từ 1%, hoặc có request bị API Gateway chặn (429).

Cài [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) trên Windows:

```powershell
winget install --id GrafanaLabs.k6 --source winget
```

Thử kịch bản ở local (job-service đang chạy ở cổng 8002 và đã nạp `seed_demo_jobs`):

```powershell
k6 run -e PEAK_RPS=3 -e RAMP=5s -e HOLD=10s load-test/search-jobs.js
```

## Chạy trên AWS

Báo cả nhóm trước: web có thể chậm và alarm có thể gửi email trong lúc chạy.

1. **Chuẩn bị:** RDS đang chạy và đã nạp dữ liệu mẫu (`seed_demo_jobs`, xem [README](../README.md#dữ-liệu-mẫu-cho-demo-và-load-test)).

2. **Bật service và nâng tạm giới hạn API Gateway.** Mặc định là 20 request/giây; không nâng thì phần lớn request nhận 429 và
   CPU không đủ cao để thêm task. Chạy trong `infra/terraform`:

   ```powershell
   terraform apply "-var=services_enabled=true" "-var=api_rate_limit=100"
   ```

3. **Chạy thử ngắn** để chắc không có lỗi, ở thư mục gốc của repo:

   ```powershell
   $web = "https://<domain CloudFront>"
   k6 run -e BASE_URL=$web -e PEAK_RPS=5 -e RAMP=15s -e HOLD=30s load-test/search-jobs.js
   ```

4. **Chạy thật** (khoảng 13 phút), giữ dashboard mở. Nếu CPU của job-service chưa vượt 60% thì tăng `PEAK_RPS` rồi chạy lại:

   ```powershell
   k6 run -e BASE_URL=$web -e PEAK_RPS=30 load-test/search-jobs.js
   ```

5. **Chờ khoảng 20 phút** sau khi hết tải để thấy số task giảm, rồi lấy lịch sử tăng giảm và chụp dashboard:

   ```powershell
   aws application-autoscaling describe-scaling-activities --service-namespace ecs --resource-id service/recruitment-cluster/job-service --query "ScalingActivities[:10].[StartTime,Description,Cause]" --output table
   ```

6. **Dọn lại:** tắt service và trả giới hạn về 20 request/giây. Không dùng RDS nữa thì stop.

   ```powershell
   # Không truyền lại api_rate_limit: giới hạn tự về mặc định 20 request/giây.
   terraform apply "-var=services_enabled=false"
   ```

## Kết quả

Chưa chạy trên AWS. Sau mỗi lần chạy, thêm một dòng và ảnh dashboard:

| Ngày | API | Đỉnh (request/giây) | Số task (trước → cao nhất → sau) | p95 | Tỉ lệ lỗi | Chi phí |
|---|---|---:|---|---:|---:|---:|

Cost Explorer cập nhật chậm khoảng một ngày, nên cột chi phí điền vào hôm sau.

## Phần nộp hồ sơ

Làm sau khi có kết quả tìm kiếm. Cần chốt trước:

- **Token:** app client chỉ cho đăng nhập SRP, nên k6 không tự lấy ID token được.
- **Dữ liệu:** mỗi ứng viên chỉ nộp một lần cho mỗi tin, nên cần nhiều cặp ứng viên và tin.
- **Email:** mỗi hồ sơ sinh một email; SES đang ở sandbox, giới hạn 200 email/ngày.
