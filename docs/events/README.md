# Sự kiện SQS

Hợp đồng sự kiện giữa **Application Service** (gửi) và **Lambda `sqs_consumer`** của Notification Service (nhận),
viết bằng [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/schema).

| Sự kiện | File | Khi nào | Người nhận (`recipient_id`) |
|---|---|---|---|
| `ApplicationSubmitted` | [application-submitted.schema.json](application-submitted.schema.json) | Ứng viên nộp hồ sơ | `employer_id` |
| `ApplicationStatusChanged` | [application-status-changed.schema.json](application-status-changed.schema.json) | Nhà tuyển dụng đổi trạng thái hồ sơ | `candidate_id` |
| `InterviewChanged` | [interview-changed.schema.json](interview-changed.schema.json) | Đặt/đổi/hủy lịch phỏng vấn (`Scheduled`, `Rescheduled`, `Cancelled`); ứng viên trả lời (`Confirmed`, `Declined`) | `candidate_id` với 3 action đầu, `employer_id` với 2 action sau |

Body của message SQS là đúng một object JSON theo schema (không bọc thêm lớp nào).
Cách Lambda lưu thông báo và xử lý idempotent: [docs/db/notification-db.md](../db/notification-db.md).

## Quy tắc

- Các trường chung: `event_id` (UUID mới cho mỗi sự kiện), `event_type`, `version`, `occurred_at` (ISO 8601 UTC, kết thúc bằng `Z`), `data`.
- **Định dạng `occurred_at`:** Python `datetime.isoformat()` sinh đuôi `+00:00` chứ không phải `Z`, schema sẽ từ chối.
  `occurred_at` còn là đầu sort key DynamoDB (`<occurred_at>#<event_id>`), nên lẫn `+00:00` với `Z` sẽ làm thông báo
  sắp sai thứ tự. Bên gửi luôn định dạng như sau:

  ```python
  from datetime import UTC, datetime

  occurred_at = datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")
  # "2026-11-19T08:30:00Z"
  ```
- `recipient_email` do Application Service điền sẵn vì Lambda chạy ngoài VPC, không gọi được User Service.
  Giá trị `null` nghĩa là không gửi email (`email_status = SKIPPED`).
- Thêm trường không bắt buộc: giữ `version`, cập nhật schema và Lambda trước rồi mới cho Application Service gửi.
  Đổi hoặc xóa trường: tăng `version`; Lambda phải xử lý được cả hai phiên bản trong lúc chuyển đổi.
- Ví dụ hợp lệ nằm trong mục `examples` của mỗi schema. Test của Notification Service kiểm tra các ví dụ này
  khớp schema (`services/notification-service/tests/test_event_schemas.py`).
