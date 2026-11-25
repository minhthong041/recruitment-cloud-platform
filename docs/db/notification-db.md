# Schema: notifications (DynamoDB)

Notification Service là Lambda nên **không dùng PostgreSQL** (Lambda nằm ngoài VPC, không giữ kết nối RDS được lâu).
Dữ liệu thông báo nằm trong một bảng DynamoDB, ghi bởi Lambda `sqs_consumer` và đọc bởi Lambda `api`.

| Thuộc tính | Giá trị |
|---|---|
| Tên bảng | `notifications` (biến môi trường `NOTIFICATIONS_TABLE`) |
| Chế độ tính phí | On-demand (`PAY_PER_REQUEST`) — rẻ khi tải thấp, không cần ước lượng capacity |
| Partition key | `user_id` (S) — `sub` Cognito của người nhận |
| Sort key | `sk` (S) — `<occurred_at>#<event_id>`, ví dụ `2026-11-19T08:30:00Z#3f1c...` |
| TTL | `expires_at` (N, epoch giây) — tự xóa sau 90 ngày |
| GSI | `unread-index`: PK `unread_user_id` (S), SK `sk` (S) — sparse index, chỉ chứa thông báo chưa đọc |

## Thuộc tính của một item

| Thuộc tính | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `user_id` | S | ✔ | Partition key |
| `sk` | S | ✔ | Sort key. Thời gian lấy từ `occurred_at` của sự kiện (không phải lúc Lambda chạy) để retry ra đúng cùng key |
| `notification_id` | S | ✔ | = `event_id` của sự kiện SQS |
| `type` | S | ✔ | `APPLICATION_SUBMITTED`, `APPLICATION_STATUS_CHANGED` |
| `title` | S | ✔ | Tiêu đề hiển thị, ví dụ "Hồ sơ của bạn đã được duyệt" |
| `content` | S | ✔ | Nội dung ngắn |
| `link` | S | | Đường dẫn trên frontend, ví dụ `/candidate/applications/<id>` |
| `data` | M | | `application_id`, `job_id`, `job_title`, `status`… để frontend hiển thị |
| `is_read` | BOOL | ✔ | Mặc định `false` |
| `read_at` | S | | ISO 8601, khi người dùng đọc |
| `unread_user_id` | S | | = `user_id` khi chưa đọc; **xóa thuộc tính này** khi đánh dấu đã đọc → item rời khỏi `unread-index` |
| `email_status` | S | ✔ | `PENDING`, `SENT`, `FAILED`, `SKIPPED` (người nhận không có email) |
| `email_error` | S | | Thông báo lỗi SES gần nhất |
| `created_at` | S | ✔ | ISO 8601, lúc ghi item |
| `expires_at` | N | ✔ | `created_at` + 90 ngày (epoch giây) |

Thông báo in-app và email nằm chung một item: `type` là loại nghiệp vụ, còn trạng thái gửi email tách riêng ở `email_status`
(bản thiết kế PostgreSQL cũ trộn `EMAIL`/`IN_APP` vào `type` nên một sự kiện phải sinh hai dòng).

## Truy vấn (access patterns)

| # | Nhu cầu | Thao tác DynamoDB |
|---|---|---|
| 1 | Lưu thông báo từ sự kiện SQS (idempotent) | `PutItem` với `ConditionExpression: attribute_not_exists(sk)` |
| 2 | Danh sách thông báo của tôi, mới nhất trước, phân trang | `Query` `user_id = :me`, `ScanIndexForward=false`, `Limit=20`, phân trang bằng `LastEvaluatedKey` |
| 3 | Đếm / liệt kê thông báo chưa đọc (badge chuông) | `Query` trên `unread-index` với `unread_user_id = :me`, `Select=COUNT` |
| 4 | Đánh dấu một thông báo đã đọc | `UpdateItem` key (`user_id`, `sk`): `SET is_read = true, read_at = :now REMOVE unread_user_id` |
| 5 | Đánh dấu tất cả đã đọc | Truy vấn #3 rồi `UpdateItem` từng item (số lượng nhỏ) |
| 6 | Cập nhật kết quả gửi email | `UpdateItem` `SET email_status = :s, email_error = :e` |

`user_id` luôn lấy từ claim `sub` của JWT, không nhận từ query string, nên người dùng chỉ đọc được thông báo của mình.

## Xử lý idempotent trong `sqs_consumer`

SQS giao tin **ít nhất một lần**, nên một sự kiện có thể tới nhiều lần:

1. Tính key từ sự kiện: `user_id = recipient_id`, `sk = occurred_at#event_id`.
2. `PutItem` có điều kiện `attribute_not_exists(sk)` với `email_status = PENDING`.
   - Thành công → sang bước 3.
   - `ConditionalCheckFailedException` → item đã tồn tại. Đọc `email_status`: nếu `SENT`/`SKIPPED` thì bỏ qua tin; nếu `PENDING`/`FAILED` thì sang bước 3 (lần trước lỗi giữa chừng).
3. Gửi email qua SES, rồi cập nhật `email_status = SENT` (hoặc `FAILED` + `email_error`).
4. Lỗi tạm thời (throttling, SES lỗi) → đưa `messageId` vào `batchItemFailures` để SQS giao lại; quá số lần thì vào DLQ.

## Định dạng sự kiện SQS (Application → Notification)

JSON Schema đầy đủ của từng sự kiện: [docs/events/](../events/README.md). Ví dụ `ApplicationStatusChanged`:

```json
{
  "event_id": "3f1c2d4e-...-uuid",
  "event_type": "ApplicationStatusChanged",
  "version": 1,
  "occurred_at": "2026-11-19T08:30:00Z",
  "data": {
    "application_id": "uuid",
    "job_id": "uuid",
    "job_title": "Backend Developer",
    "candidate_id": "uuid",
    "employer_id": "uuid",
    "old_status": "Reviewed",
    "new_status": "Approved",
    "note": "Mời bạn phỏng vấn lúc 9h sáng thứ Hai.",
    "recipient_id": "uuid",
    "recipient_email": "ung.vien@example.com"
  }
}
```

| `event_type` | Người nhận (`recipient_id`) | Ghi chú |
|---|---|---|
| `ApplicationSubmitted` | `employer_id` | `old_status = null`, `new_status = Pending`; có thêm `candidate_name` để ghi nội dung thông báo |
| `ApplicationStatusChanged` | `candidate_id` | Có `old_status`, `new_status`; `note` (lời nhắn của nhà tuyển dụng) không bắt buộc |

`recipient_email` do Application Service điền sẵn, vì Lambda chạy ngoài VPC nên không gọi được User Service qua Service Connect.
Email ứng viên (`candidate_email`) và email nhà tuyển dụng đều lấy từ User Service (`GET /api/users/internal/{id}`) lúc nộp hồ sơ,
để mọi service dùng chung một nguồn là `users.email` (được User Service cập nhật từ claim `email` của ID token).

## Terraform

Chỉ khai báo các thuộc tính dùng làm key: `user_id`, `sk`, `unread_user_id` (đều kiểu `S`); bật `ttl { attribute_name = "expires_at" }`,
`billing_mode = "PAY_PER_REQUEST"`, `point_in_time_recovery` có thể tắt khi dev để tiết kiệm.
Local: tạo bảng trên DynamoDB Local (`http://localhost:8000`) bằng script khởi tạo với cùng cấu hình.
