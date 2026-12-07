# AGENTS.md — Hướng dẫn cho AI coding agent

File này dành cho các AI agent (Claude Code, Codex, Copilot, Cursor, Gemini, ...) làm việc trong repo.
Con người đọc [README.md](README.md) và [CONTRIBUTING.md](CONTRIBUTING.md); agent đọc file này trước, sau đó tham khảo hai file trên khi cần.

## Bối cảnh dự án

Đồ án môn Điện toán đám mây của nhóm 3 người: nền tảng tuyển dụng theo kiến trúc **Polyglot Microservices** triển khai trên **AWS**.

- Kiến trúc chi tiết: [docs/project_overview.md](docs/project_overview.md)
- Kế hoạch 4 đợt / 8 tuần: `docs/KeHoach_DoAn_CloudComputing.docx`
- Ngôn ngữ trao đổi và tài liệu: **tiếng Việt**. Tên biến, hàm, commit scope: tiếng Anh.

## Cấu trúc repo

| Thư mục | Nội dung | Công nghệ |
|---|---|---|
| `services/user-service` | Định danh, hồ sơ ứng viên & công ty — `user_db` | Django REST Framework |
| `services/job-service` | Tin tuyển dụng, danh mục, Full-text Search — `job_db` | Django REST Framework |
| `services/application-service` | Nộp hồ sơ, Approve/Reject, phát sự kiện SQS — `application_db` | FastAPI (async) + SQLAlchemy |
| `services/recommendation-service` | Ghi hành vi & gợi ý việc làm | FastAPI + DynamoDB |
| `services/notification-service` | Lambda xử lý SQS → DynamoDB + SES; API đọc thông báo | AWS Lambda (Python) |
| `services/cognito-triggers` | Lambda trigger Cognito: Pre Sign-up, Post-Confirmation, Pre Token Generation | AWS Lambda (Python) |
| `frontend/` | Giao diện ứng viên & nhà tuyển dụng | React + Vite |
| `infra/terraform/` | Toàn bộ hạ tầng AWS | Terraform |
| `docs/` | ERD, DB design, OpenAPI, sơ đồ kiến trúc | — |

## Quy tắc bắt buộc

1. **Database-per-service:** không bao giờ truy cập database của service khác. Lấy dữ liệu qua API nội bộ (ECS Service Connect, URL từ biến môi trường `*_SERVICE_URL`) hoặc qua sự kiện SQS.
2. **Tiền tố API:** mọi endpoint của service nằm dưới `/api/<tên>` (`users`, `jobs`, `applications`, `recommendations`, `notifications`). Luôn giữ `GET /api/<tên>/health`.
3. **Contract-first:** thêm hoặc đổi API thì cập nhật spec trong `docs/openapi/` trong cùng thay đổi.
4. **Không hard-code bí mật hay cấu hình môi trường:** đọc từ biến môi trường (Django: `os.environ`; FastAPI: `app/config.py` dùng pydantic-settings). Không tạo hay commit `.env`, `terraform.tfvars`, access key.
5. **Xác thực:** JWT được Cognito Authorizer trên API Gateway kiểm tra; service đọc thông tin người dùng từ claims, không tự triển khai đăng nhập/mật khẩu.
6. **Hạ tầng chỉ thay đổi qua Terraform** trong `infra/terraform/`. Không hướng dẫn tạo tài nguyên thủ công trên Console trừ khi được yêu cầu. Ưu tiên lựa chọn rẻ (RDS Single-AZ, không NAT Gateway khi dev).
7. **Không tự chạy lệnh tác động lên AWS** (`terraform apply/destroy`, `aws ... delete/update`) hay đẩy code (`git push`) khi chưa được người dùng đồng ý.
8. **Phạm vi:** chỉ sửa service liên quan tới yêu cầu; mỗi thành viên sở hữu service riêng (xem bảng phân công trong README).

## Quy ước code

- **Python 3.12**, lint/format bằng `ruff` (cấu hình ở `ruff.toml`). Chạy `ruff check .` và `ruff format .` trước khi kết thúc.
- **Django:** mỗi service có một app nghiệp vụ (`users`, `jobs`); thay đổi model phải kèm migration (`python manage.py makemigrations`). CI kiểm tra migration bị thiếu.
- **Migration (Django và Alembic) chỉ mở rộng schema:** thêm bảng, cột nullable/có default, index. Không xóa/đổi tên cột trong cùng lần deploy với code mới; lý do xem `CONTRIBUTING.md`.
- **FastAPI:** router đặt trong `app/routers/`, cấu hình trong `app/config.py`, truy cập DB qua `app/db.py` (application) hoặc `app/dynamodb.py` (recommendation). Dùng `async` cho I/O.
- **Lambda:** code trong `services/notification-service/src/`; handler SQS phải trả `batchItemFailures` và xử lý idempotent.
- **Frontend:** gọi API qua `src/api/client.js`; trang ứng viên ở `src/pages/candidate`, nhà tuyển dụng ở `src/pages/employer`.
- **Test:** mỗi endpoint/handler mới cần ít nhất một test.
- **Commit:** Conventional Commits với scope là service, ví dụ `feat(job): thêm API lọc theo kỹ năng`.

## Môi trường Python và biến môi trường

- Mỗi service có **`.venv` riêng** trong thư mục service (tạo bằng `scripts/setup-venvs.ps1` hoặc `bash scripts/setup-venvs.sh`). Luôn chạy Python, pip, pytest, ruff **bằng interpreter trong `.venv` của đúng service**, không dùng Python hệ thống:
  - Windows: `services/<svc>/.venv/Scripts/python.exe -m pytest`
  - macOS/Linux: `services/<svc>/.venv/bin/python -m pytest`
- Nếu `.venv` chưa có hoặc thiếu thư viện, chạy script setup cho service đó thay vì `pip install` lẻ tẻ.
- Thêm thư viện: sửa `requirements.txt` / `requirements-dev.txt` với khoảng phiên bản, không `pip freeze`.
- Thêm biến môi trường: cập nhật `.env.example` của service trong cùng thay đổi. Không đọc, in ra hay sửa nội dung file `.env` thật của người dùng trừ khi được yêu cầu.
- Thứ tự ưu tiên cấu hình: biến môi trường thật > `.env` > mặc định trong code. Trên AWS không có `.env`.

## Lệnh thường dùng

```bash
# Chạy toàn bộ backend local (PostgreSQL + DynamoDB Local + 4 service)
docker compose up --build

# Chỉ bật database để chạy service trực tiếp bằng venv
docker compose up -d postgres dynamodb

# Test (chạy trong thư mục service, bằng python của .venv)
.venv/Scripts/python.exe manage.py test                    # Django (user-service, job-service)
.venv/Scripts/python.exe -m pytest                         # FastAPI / Lambda

# Lint
.venv/Scripts/python.exe -m ruff check . && .venv/Scripts/python.exe -m ruff format --check .

# Frontend
cd frontend && npm install && npm run dev                  # http://localhost:5173
cd frontend && npm run build

# Hạ tầng (chỉ plan; apply cần người dùng đồng ý)
cd infra/terraform && terraform plan
```

Cổng local: user 8001, job 8002, application 8003, recommendation 8004, PostgreSQL **5433** (docker; 5432 có thể là PostgreSQL cài sẵn của người dùng), DynamoDB Local 8000.

## Trước khi báo hoàn thành

- [ ] Test và `ruff check` của service bị sửa đều đạt
- [ ] Cập nhật `docs/openapi` nếu đổi API; cập nhật `docs/project_overview.md` nếu đổi kiến trúc
- [ ] Không có bí mật, file `.env` hay file tạm của agent trong thay đổi
