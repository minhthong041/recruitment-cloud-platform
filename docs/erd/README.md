# ERD

Sơ đồ quan hệ thực thể cho từng database PostgreSQL: `user_db`, `job_db`, `application_db`.
Hai bảng DynamoDB (`notifications`, `recommendation-events`) không có quan hệ nên chỉ mô tả trong [docs/db](../db).

Nguồn sự thật là thiết kế trong [docs/db](../db) (xuất từ DrawSQL). Ảnh ở đây vẽ lại bằng draw.io để đưa vào báo cáo;
khi đổi schema thì sửa `docs/db/*.md` trước, rồi cập nhật sơ đồ tương ứng.

| Database | Bản gốc (sửa bằng draw.io) | Ảnh |
|---|---|---|
| `user_db` | [user_db.drawio](user_db.drawio) | [user_db.drawio.png](user_db.drawio.png) |
| `job_db` | [job_db.drawio](job_db.drawio) | [job_db.drawio.png](job_db.drawio.png) |
| `application_db` | [application_db.drawio](application_db.drawio) | [application_db.drawio.png](application_db.drawio.png) |

Ảnh PNG có nhúng XML của sơ đồ, mở lại bằng draw.io vẫn sửa được. Xuất lại bằng CLI:

```bash
draw.io -x -f png -e -b 20 -s 1.5 -o docs/erd/user_db.drawio.png docs/erd/user_db.drawio
```

## user_db

![ERD user_db](user_db.drawio.png)

## job_db

![ERD job_db](job_db.drawio.png)

## application_db

![ERD application_db](application_db.drawio.png)
