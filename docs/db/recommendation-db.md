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

Đã chốt ở việc 45, gộp hai cách từng ghi trong tài liệu: file kế hoạch ghi "độ trùng kỹ năng
(Jaccard) giữa ứng viên và job + trọng số hành vi", bản cũ của mục này chỉ ghi "cộng điểm theo hành vi".
Công thức dưới đây là Jaccard, với kỹ năng của ứng viên lấy từ hành vi (có trọng số) hoặc từ hồ sơ.
Code: `services/recommendation-service/app/recommender.py`.

**Đầu vào** (gọi song song):
- Job Service `GET /api/jobs/internal/open-with-skills?limit=200` (kèm `X-Internal-Token`): các tin `Open`
  chưa quá hạn, mới nhất trước, kèm `skill_ids`. Lỗi → 503.
- Truy vấn #2: tối đa 50 sự kiện gần nhất.
- Truy vấn #4: **mọi** tin đã `APPLY` (đọc hết các trang, không chỉ trong 50 sự kiện), để loại ra.
  DynamoDB lỗi → 503, vì không loại được tin đã nộp.

**Chiến lược `history`** (có sự kiện):
1. Trọng số mỗi sự kiện = `APPLY` 3, `CLICK` 2, `VIEW` 1, nhân `0,5^(số ngày đã qua / 14)` (giảm một nửa sau 14 ngày).
2. Cộng trọng số theo từng kỹ năng (`skills`), tỉnh (`province_code`), hình thức (`work_model`) của sự kiện,
   rồi chia cho giá trị lớn nhất của từng chiều để về khoảng (0, 1]. Gọi là mức quan tâm `u`.
3. Độ khớp kỹ năng của tin có tập kỹ năng `J` là **Jaccard có trọng số**:
   `Σ_{k∈J} u_k / (|J| + Σ_{k∉J} u_k)`. Bằng 1 khi tin có đúng các kỹ năng ứng viên quan tâm nhất;
   tin có thêm kỹ năng không liên quan thì điểm giảm.
4. Điểm = `10 × (0,7 × khớp kỹ năng + 0,2 × u[tỉnh của tin] + 0,1 × u[hình thức của tin])`.
   Tin không khớp kỹ năng lẫn tỉnh thì bỏ (chỉ có 3 hình thức làm việc nên trùng hình thức là quá chung chung).
5. Loại tin đã `APPLY`, rồi xếp hai nhóm: tin có trùng ít nhất một kỹ năng trước, tin không trùng kỹ năng nào
   (chỉ khớp tỉnh) sau; trong mỗi nhóm điểm giảm dần (bằng điểm thì tin mới hơn trước). Lấy `limit` tin (mặc định 10).
   Lý do: ứng viên xem nhiều tin có kỹ năng khác nhau thì mức quan tâm mỗi kỹ năng thấp, nên điểm kỹ năng nhỏ,
   trong khi điểm tỉnh + hình thức vẫn tối đa 3. Ví dụ sau 5 lượt `VIEW` các tin Python (mỗi tin thêm 2 kỹ năng
   khác nhau) ở Hồ Chí Minh, kết hợp: tin Kế toán ở Hồ Chí Minh, kết hợp được 3,00 điểm, cao hơn tin Python ở
   Hà Nội, từ xa (2,33). Vì vậy `score` trong kết quả `history` không nhất thiết giảm dần ở chỗ chuyển nhóm.

**Chiến lược `profile`**: dùng khi chưa có sự kiện, hoặc sự kiện không khớp tin nào đang mở (ví dụ chỉ xem các tin
đã đóng). Gọi User Service `GET /api/users/internal/{id}/skills`; điểm = `10 × Jaccard(skill_id hồ sơ, skill_ids tin)`,
bỏ tin điểm 0.

**Chiến lược `latest`**: chưa có cả hai, hoặc User Service lỗi (không trả 503): các tin mới nhất, điểm 0.

Số tin trả về có thể ít hơn `limit`: `history`/`profile` chỉ trả tin có điểm > 0, không bù bằng tin mới nhất.
`reasons` là câu ngắn để hiển thị dưới thẻ việc, ví dụ "Khớp kỹ năng bạn quan tâm: Python, Django",
"Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh", "Hình thức làm việc bạn hay chọn: Từ xa",
"Khớp kỹ năng trong hồ sơ: Python", "Tin mới đăng".

Giới hạn đã biết:
- Chỉ chấm điểm 200 tin đang mở mới nhất; đủ cho dữ liệu đồ án, cần phân trang nếu nhiều tin hơn.
- Tin đã nộp được loại dựa vào sự kiện `APPLY` do frontend gửi (từ việc 38). Hồ sơ nộp trước khi có tracking
  không có sự kiện `APPLY`, và sự kiện tự xóa sau 180 ngày (TTL), nên các tin đó vẫn có thể được gợi ý lại.
  Muốn chính xác hơn thì nhận sự kiện nộp hồ sơ qua SQS hoặc hỏi Application Service.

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
