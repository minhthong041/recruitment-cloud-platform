# Database

Thiết kế chi tiết lưu trữ, mỗi service một database riêng (database-per-service):

| File | Service | Loại |
|---|---|---|
| [user-db.md](user-db.md) | User Service | PostgreSQL `user_db` (xuất từ DrawSQL) |
| [job-db.md](job-db.md) | Job Service | PostgreSQL `job_db` (xuất từ DrawSQL) |
| [application-db.md](application-db.md) | Application Service | PostgreSQL `application_db` (xuất từ DrawSQL) |
| [notification-db.md](notification-db.md) | Notification Service | DynamoDB `notifications` + định dạng sự kiện SQS |
| [recommendation-db.md](recommendation-db.md) | Recommendation Service | DynamoDB `recommendation-events` |

Ghi chú:

- PostgreSQL: danh sách bảng, index (vd: GIN cho Full-text Search ở `job_db`), ràng buộc.
- DynamoDB: thiết kế theo truy vấn cần dùng (Partition key, Sort key, GSI, TTL). DrawSQL không vẽ được DynamoDB nên viết tay.
- Tham chiếu giữa các database (vd `applications.job_id`, `candidate_skills.skill_id`) chỉ là tham chiếu logic, không có khóa ngoại.
