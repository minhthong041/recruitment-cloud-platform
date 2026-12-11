# Quy trình làm việc nhóm

## Thiết lập repository trên GitHub (làm 1 lần)

1. Thêm 2 thành viên còn lại làm collaborator (Settings → Collaborators).
2. Bảo vệ nhánh `main` (Settings → Branches → Add rule):
   - Require a pull request before merging, với ít nhất 1 approval
   - Require status checks to pass (chọn các job của workflow **CI - Lint & Test**)
3. Tạo board **GitHub Projects** (cột: Todo / In progress / Review / Done) và chia task theo kế hoạch từng đợt.
4. Tạo environment `aws` (Settings → Environments) và khai báo Variables cho các workflow deploy.

## Thiết lập máy cá nhân (mỗi thành viên làm 1 lần)

1. Cài Docker Desktop, Python 3.12, Node.js 22, Git (và Terraform + AWS CLI nếu làm hạ tầng).
2. Clone repo, rồi tạo venv + file `.env` cho các service:
   - Windows: `.\scripts\setup-venvs.ps1`
   - macOS / Linux: `bash scripts/setup-venvs.sh`
3. Cài thư viện frontend: `cd frontend && npm ci`.
4. Trong VS Code chọn interpreter `services/<service-của-bạn>/.venv`.
5. Từ lần pull sau, cập nhật thư viện theo mục [Sau mỗi lần pull](README.md#sau-mỗi-lần-pull) trong README.

Quy ước về môi trường:

- **Mỗi service một `.venv` riêng** trong thư mục service. Không cài thư viện vào Python chung của máy.
- **Thêm thư viện:** sửa `requirements.txt` (thư viện chạy) hoặc `requirements-dev.txt` (test/lint), ghi khoảng phiên bản (vd: `boto3>=1.35`), rồi chạy lại script setup. Không dùng `pip freeze > requirements.txt`.
- **Thêm biến môi trường:** thêm vào `.env.example` (kèm chú thích) trong cùng PR, đọc biến qua `config/settings.py` (Django) hoặc `app/config.py` (FastAPI). Báo cho C nếu biến cần khai báo trên AWS (ECS Task Definition, Lambda, Secrets Manager).
- **Không commit** `.venv/`, `.env`, `terraform.tfvars`.
- PostgreSQL của docker compose mở ở cổng **5433** trên máy (5432 hay bị PostgreSQL cài sẵn chiếm).

## Nhánh (branch)

Không commit trực tiếp vào `main`. Mỗi task tạo một nhánh riêng từ `main`:

| Loại | Mẫu tên | Ví dụ |
|---|---|---|
| Tính năng | `feature/<service>-<mo-ta>` | `feature/job-filter-by-skill` |
| Sửa lỗi | `fix/<service>-<mo-ta>` | `fix/user-profile-validation` |
| Hạ tầng | `infra/<mo-ta>` | `infra/rds-module` |
| Tài liệu | `docs/<mo-ta>` | `docs/erd-v1` |

## Commit message

Theo [Conventional Commits](https://www.conventionalcommits.org/), phạm vi là tên service:

```
feat(job): thêm API lọc việc làm theo kỹ năng
fix(application): chặn nộp trùng hồ sơ
infra(ecs): thêm auto scaling theo CPU
docs(openapi): cập nhật spec user-service
```

## Pull Request

1. Rebase/merge `main` mới nhất trước khi mở PR.
2. Điền đủ checklist trong template PR.
3. CI phải xanh và có ít nhất 1 thành viên khác approve.
4. Dùng **Squash and merge**, sau đó xóa nhánh.

## Quy ước chung

- **Contract-first:** thay đổi API thì cập nhật `docs/openapi` trước, báo cho người dùng API đó.
- **API công khai (không cần đăng nhập):** ghi `security: []` trong OpenAPI và thêm route vào `infra/terraform/modules/api/routes.json`; báo C duyệt. API không khai báo mặc định cần đăng nhập.
- **Không commit bí mật:** `.env`, `terraform.tfvars`, access key. Dùng `.env.example` để mô tả biến cần có.
- **Mỗi service một database:** không truy vấn trực tiếp database của service khác; gọi qua API hoặc sự kiện SQS.
- **Health check:** mọi service phải có `GET /api/<service>/health` (ALB dùng để kiểm tra).
- **Migration chỉ mở rộng schema:** workflow deploy chạy migrate *trước* khi thay task, nên code cũ luôn chạy trên schema mới
  một lúc (và lâu dài nếu deploy bị rollback). Mỗi migration chỉ thêm bảng, thêm cột nullable hoặc có default, thêm index.
  Xóa/đổi tên cột hoặc đổi kiểu tách làm 2 lần deploy: lần 1 code thôi dùng cột cũ, lần 2 mới xóa cột.
- **Code style:** Python dùng `ruff` (cấu hình ở `ruff.toml`); chạy `ruff check .` trước khi push.
