# Schema: recommendation-events (DynamoDB)

Recommendation Service ghi lại hành vi của ứng viên với tin tuyển dụng và dùng lịch sử đó để gợi ý việc làm.
Dữ liệu ghi nhiều, đọc theo từng người dùng, không cần JOIN → phù hợp DynamoDB.

| Thuộc tính | Giá trị |
|---|---|
| Tên bảng | `recommendation-events` (biến môi trường `EVENTS_TABLE_NAME`) |
| Chế độ tính phí | On-demand (`PAY_PER_REQUEST`) |
| Partition key | `user_id` (S) — `sub` Cognito của ứng viên |
| Sort key | `sk` (S) — `<timestamp>#<event_id>`, ví dụ `2026-11-19T08:30:00.123Z#9b2e...` |
| TTL | `expires_at` (N, epoch giây) — tự xóa sau 180 ngày |
| GSI | Không cần ở giai đoạn đầu (xem phần "Mở rộng") |

## Thuộc tính của một item

| Thuộc tính | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `user_id` | S | ✔ | Partition key, lấy từ claim `sub` của JWT |
| `sk` | S | ✔ | Sort key, sắp theo thời gian; `event_id` (UUID) tránh trùng khi cùng mili giây |
| `event_id` | S | ✔ | UUID do service sinh |
| `event_type` | S | ✔ | `VIEW` (mở chi tiết job), `CLICK` (bấm từ danh sách gợi ý / tìm kiếm), `APPLY` (nộp hồ sơ) |
| `job_id` | S | ✔ | UUID của tin tuyển dụng |
| `skills` | SS | | Bản sao `slug` kỹ năng của job tại thời điểm ghi, ví dụ `{"python","django"}` |
| `province_code` | S | | Bản sao mã tỉnh của job |
| `work_model` | S | | Bản sao hình thức làm việc (`onsite`, `remote`, `hybrid`) |
| `source` | S | | Nơi phát sinh: `search`, `recommendation`, `job_detail` |
| `created_at` | S | ✔ | ISO 8601 |
| `expires_at` | N | ✔ | `created_at` + 180 ngày (epoch giây) |

Các thuộc tính bản sao (`skills`, `province_code`, `work_model`) do **Recommendation Service tự lấy** từ Job Service
(`GET /api/jobs/<id>` qua Service Connect) khi ghi sự kiện, không tin dữ liệu frontend gửi lên.
Nhờ có bản sao, lúc tính gợi ý chỉ cần một `Query` mà không phải gọi Job Service cho từng sự kiện.

## Truy vấn (access patterns)

| # | Nhu cầu | Thao tác DynamoDB |
|---|---|---|
| 1 | Ghi một hành vi | `PutItem` |
| 2 | Lấy N hành vi gần nhất của ứng viên (đầu vào thuật toán) | `Query` `user_id = :me`, `ScanIndexForward=false`, `Limit=50` |
| 3 | Lấy hành vi trong khoảng thời gian (vd 30 ngày gần nhất) | `Query` `user_id = :me AND sk BETWEEN :from AND :to` |
| 4 | Danh sách job ứng viên đã nộp (để loại khỏi gợi ý) | Truy vấn #2/#3 rồi lọc `event_type = APPLY` (`FilterExpression`) |

## Thuật toán gợi ý (content-based, đủ cho đồ án)

1. Truy vấn #2 lấy tối đa 50 sự kiện gần nhất.
2. Cộng điểm cho từng kỹ năng: `APPLY` = 3, `CLICK` = 2, `VIEW` = 1, nhân hệ số giảm dần theo thời gian.
   Tương tự cho `province_code` và `work_model`.
3. Gọi Job Service tìm các job `Open` khớp các kỹ năng / tỉnh có điểm cao nhất.
4. Loại job đã `APPLY`, xếp hạng theo tổng điểm khớp, trả về top 10.
5. **Cold start** (chưa có sự kiện nào): dùng kỹ năng trong hồ sơ ứng viên (User Service), nếu vẫn trống thì trả các job `Open` mới nhất.

## Lưu ý khi ghi sự kiện

- `VIEW` dễ bị ghi lặp khi người dùng tải lại trang: frontend chỉ gửi một lần cho mỗi lần mở trang; backend có thể bỏ qua `VIEW`
  cùng `job_id` trong 5 phút gần nhất (dựa vào kết quả truy vấn #3). Đây là chống trùng "best effort" (đọc rồi mới ghi,
  không có điều kiện ghi), hai request gần như cùng lúc vẫn có thể cùng được ghi; hệ quả chỉ là lặp một hành vi `VIEW`.
- Ghi sự kiện không được làm chậm trải nghiệm: frontend gọi API theo kiểu "fire-and-forget", lỗi ghi chỉ log, không báo lỗi cho người dùng.
- Sự kiện `APPLY` có thể do frontend gửi sau khi nộp hồ sơ thành công. Về sau có thể chuyển sang nhận từ SQS của Application Service.

## Mở rộng (chưa cần)

- Thống kê lượt xem cho nhà tuyển dụng: thêm GSI `job-index` (PK `job_id`, SK `sk`), hoặc bảng đếm riêng
  (`job_id` → `view_count`, tăng bằng `UpdateItem ADD`). Đây cũng là chỗ thay cho cột `jobs.view_count` trong `job_db`.

## Terraform

Chỉ khai báo `user_id` và `sk` (kiểu `S`) trong `attribute`, bật `ttl { attribute_name = "expires_at" }`,
`billing_mode = "PAY_PER_REQUEST"`. Local: tạo bảng cùng cấu hình trên DynamoDB Local (`http://localhost:8000`).
