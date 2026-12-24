# JobStream

JobStream là nền tảng kết nối người tìm việc và nhà tuyển dụng, xây dựng theo kiến trúc **Polyglot Microservices** và triển khai trên **AWS**. Đây là đồ án môn Điện toán đám mây của nhóm 3 thành viên, được phát triển tiếp trong môn Quản lý dự án phần mềm với 4 thành viên.

- Tổng quan kiến trúc: [docs/project_overview.md](docs/project_overview.md)
- Kế hoạch 8 tuần: [docs/KeHoach_DoAn_CloudComputing.docx](docs/KeHoach_DoAn_CloudComputing.docx)
- Quy trình làm việc nhóm: [CONTRIBUTING.md](CONTRIBUTING.md)
- Bắt đầu nhanh: [chạy local](#chạy-local) · [deploy lên AWS](#deploy-lên-aws)

## Kiến trúc tóm tắt

[![Kiến trúc AWS](docs/architecture/architecture-final.drawio.png)](docs/architecture/README.md)

| Service                | Công nghệ             | Lưu trữ                         | Chạy trên            | Tiền tố API            |
| ---------------------- | --------------------- | ------------------------------- | -------------------- | ---------------------- |
| User Service           | Django REST Framework | RDS PostgreSQL `user_db`        | ECS Fargate          | `/api/users`           |
| Job Service            | Django REST Framework | RDS PostgreSQL `job_db`         | ECS Fargate          | `/api/jobs`            |
| Application Service    | FastAPI               | RDS PostgreSQL `application_db` | ECS Fargate          | `/api/applications`    |
| Recommendation Service | FastAPI               | DynamoDB                        | ECS Fargate          | `/api/recommendations` |
| Notification Service   | AWS Lambda (Python)   | DynamoDB + SES                  | Lambda (SQS trigger) | `/api/notifications`   |

Luồng request: **CloudFront (React)** → **API Gateway** (Cognito JWT Authorizer) → **VPC Link / ALB** → **ECS Fargate**. Sự kiện nộp hồ sơ: **Application Service** → **SQS** → **Lambda Notification** → **SES**.

## Cấu trúc thư mục

```
.
├── services/
│   ├── user-service/            # Django  (thành viên A)
│   ├── job-service/             # Django  (thành viên A)
│   ├── application-service/     # FastAPI (thành viên B)
│   ├── recommendation-service/  # FastAPI (thành viên B)
│   ├── notification-service/    # Lambda  (thành viên B)
│   └── cognito-triggers/        # Lambda trigger của Cognito (thành viên A)
├── frontend/                    # React + Vite (cả nhóm, C dựng khung)
├── infra/terraform/             # Hạ tầng AWS dạng code (thành viên C)
├── scripts/                     # Script hỗ trợ (khởi tạo DB local, ...)
├── load-test/                   # Kịch bản k6 đo tải API (xem docs/load-test.md)
├── docs/                        # ERD, OpenAPI, sơ đồ kiến trúc, kế hoạch
├── .github/workflows/           # CI (lint/test) và deploy lên AWS
└── docker-compose.yml           # Môi trường phát triển local
```

## Chạy local

Yêu cầu: Git, Docker Desktop (đang mở), Node.js 22. Python 3.12 chỉ cần khi chạy test hoặc service [ngoài Docker](#môi-trường-ảo-python-venv).
Không cần tài khoản AWS hay file `.env`.

```bash
git clone https://github.com/minhthong041/recruitment-cloud-platform.git
cd recruitment-cloud-platform

# 1. Backend + PostgreSQL + DynamoDB Local (tự tạo bảng). Để terminal này chạy.
docker compose up --build

# 2. Nạp dữ liệu mẫu (terminal khác, chỉ cần một lần). Bỏ qua thì web chưa có tin nào.
docker compose exec job-service python manage.py seed_demo_jobs
docker compose exec user-service python manage.py seed_demo_users

# 3. Frontend
cd frontend
npm ci
npm run dev
```

Mở http://localhost:5173. Khi chạy dev, trang **Đăng nhập** có nút "Vào thử" theo vai trò (ứng viên / nhà tuyển dụng)
để xem các trang mà chưa cần Cognito. Trang http://localhost:5173/status hiển thị trạng thái của 4 service.

Bản local không có SQS, Lambda, S3 và SES, nên **không upload được CV và ảnh, không có thông báo và email**. Muốn thử trọn luồng nộp hồ sơ thì dùng bản trên AWS.

Dừng bằng `Ctrl+C`; `docker compose down` gỡ container và giữ dữ liệu PostgreSQL, thêm `-v` để xóa cả dữ liệu.

### Sau mỗi lần pull

Code mới có thể thêm thư viện. Dừng `npm run dev` nếu đang chạy, rồi chạy ở thư mục gốc của repo:

```powershell
docker compose up --build -d     # build lại image và chạy nền
cd frontend; npm ci; cd ..       # cài lại thư viện frontend
.\scripts\setup-venvs.ps1        # chỉ khi dùng venv; macOS/Linux: bash scripts/setup-venvs.sh
```

Backend chạy nền nên xem log bằng `docker compose logs -f`, dừng bằng `docker compose stop` (hoặc `down`).
Nếu đang chạy `docker compose up` ở terminal khác thì dừng phiên đó trước, vì `up -d` sẽ tạo lại container và làm phiên đó thoát.
Migration tự chạy khi container khởi động, không cần chạy `migrate` bằng tay.
DynamoDB Local chỉ lưu trong bộ nhớ: container `dynamodb` khởi động lại hoặc bị tạo lại thì dữ liệu hành vi ở local mất, còn bảng được tự tạo lại.

`npm ci` xóa `node_modules` rồi cài đúng theo `package-lock.json`. Trên Windows, `npm run dev` đang chạy có thể khóa file
và làm lệnh này lỗi `EPERM`. Thiếu thư viện (ví dụ `react-markdown`) thì `npm test` và `npm run build` đều lỗi.
Chỉ dùng `npm install <tên-gói>` khi thêm thư viện mới.

`setup-venvs` cài lại `requirements-dev.txt` vào venv đã có, nên venv cũ nhận được thư viện mới
(ví dụ `moto` của recommendation-service, thiếu thì không chạy được test).

### Frontend

- Khung giao diện: Mantine 8 (theme chung ở `frontend/src/theme.js`), React Router 7 (bảng route ở `frontend/src/router.jsx`).
- Wireframe, bảng route và người phụ trách từng trang: [docs/frontend/wireframes.md](docs/frontend/wireframes.md).
- Trang ứng viên ở `src/pages/candidate`, nhà tuyển dụng ở `src/pages/employer`. Mỗi trang mở đầu bằng `PageHeader`;
  khi tải dữ liệu dùng `LoadingState` / `ErrorState` / `EmptyState`; trạng thái tin và hồ sơ dùng `StatusBadge`.
  Không viết mã màu trực tiếp, lấy màu từ theme.
- Gọi API qua `src/api/client.js` (`apiGet`, `apiPost`, ...). Lỗi luôn là `ApiError` (`status`, `message`, `fieldErrors`);
  lỗi validate gắn vào form bằng `form.setErrors(error.fieldErrors)` (khóa phẳng như `address.province`). JWT được gắn tự động khi đăng nhập bằng Cognito.
- `useAuth()` trả `user`, `role`, `isAuthenticated`, `logout`. `VITE_AUTH_MODE`: `mock` (vào thử theo vai trò) hoặc `cognito`;
  để trống thì dev là `mock`, bản build là `cognito`.
- Chế độ `mock` không có API Gateway nên client tự gửi header `x-user-sub`, `x-user-email`, `x-user-groups`
  (sub cố định cho mỗi vai trò, xem `MOCK_SUBS` trong `src/auth/AuthProvider.jsx`), nhờ vậy gọi được API thật của
  các service chạy bằng `docker compose`. Chế độ `cognito` không gửi các header này (API Gateway ghi đè từ JWT).
- Kiểm tra trước khi push: `npm test` và `npm run build` (CI chạy cả hai).

| Thành phần             | URL local                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Frontend               | http://localhost:5173                                                                        |
| User Service           | http://localhost:8001/api/users/health                                                       |
| Job Service            | http://localhost:8002/api/jobs/health                                                        |
| Application Service    | http://localhost:8003/api/applications/health (Swagger: `/api/applications/docs`)            |
| Recommendation Service | http://localhost:8004/api/recommendations/health (Swagger: `/api/recommendations/docs`)      |
| PostgreSQL             | `localhost:5433` (postgres / postgres), cổng 5433 để không trùng PostgreSQL cài sẵn trên máy |
| DynamoDB Local         | http://localhost:8000                                                                        |

### Bảng DynamoDB Local

DynamoDB Local chạy ở chế độ `-inMemory`, khởi động lại là mất bảng. `docker compose up` tự tạo lại bảng
`notifications` và `recommendation-events` qua service `dynamodb-init`. Khi chỉ bật database để chạy service bằng venv:

```powershell
docker compose up -d dynamodb
services\recommendation-service\.venv\Scripts\python.exe scripts\init_dynamodb.py             # tạo bảng còn thiếu
services\recommendation-service\.venv\Scripts\python.exe scripts\init_dynamodb.py --recreate  # xóa và tạo lại
```

Cấu hình bảng trong script phải giống Terraform; xem `docs/db/notification-db.md`, `docs/db/recommendation-db.md`.

## Môi trường ảo Python (venv)

Chạy bằng `docker compose` thì **không cần** venv. Khi muốn chạy test, lint, `manage.py` trực tiếp trên máy hoặc để IDE gợi ý code, mỗi service dùng **một `.venv` riêng** đặt trong thư mục của service đó (đã có trong `.gitignore`).

Tạo venv cho cả 5 service bằng một lệnh (chạy lại khi `requirements*.txt` thay đổi):

```powershell
# Windows (PowerShell)
.\scripts\setup-venvs.ps1
```

```bash
# macOS / Linux / Git Bash
bash scripts/setup-venvs.sh
```

Hoặc tạo thủ công cho một service:

```powershell
cd services\user-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
```

Nếu PowerShell báo lỗi không chạy được script, chạy một lần: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

VS Code: `Ctrl+Shift+P` → **Python: Select Interpreter** → chọn `services/<service>/.venv`.

## Biến môi trường (.env)

Mỗi service và frontend có file **`.env.example`** (được commit) mô tả các biến cần có. Khi chạy trực tiếp trên máy, sao chép thành **`.env`** (không commit) rồi chỉnh nếu cần. Script `setup-venvs` tự tạo `.env` từ `.env.example` nếu chưa có.

| Vị trí                                          | Biến chính                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| `services/user-service`, `services/job-service` | `DJANGO_SECRET_KEY`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `INTERNAL_API_TOKEN`; user-service thêm `JOB_SERVICE_URL`, `JOB_SERVICE_TIMEOUT`; job-service thêm `USER_SERVICE_URL`, `USER_SERVICE_TIMEOUT` |
| `services/application-service`                  | `DATABASE_URL`, `SQS_QUEUE_URL`, `CV_BUCKET_NAME`, `MEDIA_BUCKET_NAME`, `MEDIA_BASE_URL`, `*_SERVICE_URL`, `INTERNAL_API_TOKEN` |
| `services/recommendation-service`               | `DYNAMODB_ENDPOINT_URL`, `EVENTS_TABLE_NAME`, `*_SERVICE_URL`, `INTERNAL_API_TOKEN` |
| `services/notification-service`                 | `NOTIFICATIONS_TABLE`, `SES_SENDER_EMAIL`, `FRONTEND_BASE_URL` (trên AWS do Terraform khai báo) |
| `frontend`                                      | `VITE_API_BASE_URL`, `VITE_COGNITO_*`, `VITE_MEDIA_BASE_URL`, `VITE_AUTH_MODE` |

`INTERNAL_API_TOKEN` phải **giống nhau** ở user-service, job-service, application-service và recommendation-service
(header `X-Internal-Token` khi gọi `/api/users/internal/*`, `/api/jobs/internal/*`). `docker compose` đã đặt sẵn một giá trị chung cho local.

Thứ tự ưu tiên: biến môi trường thật (docker compose, ECS) > file `.env` > giá trị mặc định trong code. Vì vậy `docker compose` không bị ảnh hưởng bởi `.env` local.

## Chạy service và test trực tiếp trên máy

```powershell
docker compose up -d postgres dynamodb   # chỉ bật database

cd services\user-service
.\.venv\Scripts\Activate.ps1
python manage.py migrate
python manage.py runserver 8001          # http://localhost:8001/api/users/health
python manage.py test

cd ..\application-service
.\.venv\Scripts\Activate.ps1
alembic upgrade head                     # tạo/cập nhật bảng trong application_db
uvicorn app.main:app --reload --port 8003
pytest
```

Application Service quản lý schema bằng **Alembic** (async, driver asyncpg): model ở `app/models.py`, migration ở `migrations/versions/`.
Đổi model thì tạo migration bằng `alembic revision --autogenerate -m "<mô tả>"`, đọc lại file sinh ra rồi commit cùng thay đổi.
`docker compose up` tự chạy `alembic upgrade head` trước khi bật service.

## Dữ liệu mẫu cho demo và load test

Danh mục kỹ năng ngoài IT (kinh doanh, marketing, kế toán, nhân sự, cơ khí, logistics, nhà hàng – khách sạn) được nạp bởi migration `0004` của job-service, nên `migrate` là đủ. Tin và tài khoản mẫu nạp bằng hai lệnh, **chạy theo thứ tự** (user-service cần Job Service để lấy mã kỹ năng của ứng viên):

```bash
# Trong services/job-service: 7 nhà tuyển dụng, 52 tin đang mở thuộc 6 nhóm ngành
python manage.py seed_demo_jobs

# Trong services/user-service: hồ sơ 7 công ty và 10 ứng viên (kỹ năng, kinh nghiệm, địa chỉ)
python manage.py seed_demo_users            # cần JOB_SERVICE_URL trỏ tới job-service đang chạy
python manage.py seed_demo_users --skip-skills   # không gọi Job Service, ứng viên không có kỹ năng
```

- Chạy lại không tạo trùng: tin khóa theo (nhà tuyển dụng, tiêu đề), tài khoản khóa theo id cố định `5eed0000-...`; chạy lại chỉ cập nhật nội dung và gia hạn hạn nộp thêm 60 ngày.
- Xóa dữ liệu mẫu (không đụng dữ liệu thật): thêm `--clear` vào mỗi lệnh. Danh mục kỹ năng được giữ lại.
- Đây là bản ghi trong database, không phải tài khoản Cognito: muốn đăng nhập thật phải tạo user trên Cognito.
- Trên Windows nếu console báo lỗi `UnicodeEncodeError`, đặt `PYTHONUTF8=1` trước khi chạy.
- Trên AWS: chạy cùng lệnh bằng ECS run-task (command override) với image của service đó và biến môi trường có sẵn của task; migrate đã chạy trong pipeline deploy. Hai nhà tuyển dụng mẫu không có trong Cognito nên chỉ hiện ở trang công ty và danh sách tin.
- Sửa dữ liệu mẫu ở `services/job-service/jobs/demo_data.py` và `services/user-service/users/demo_data.py`; danh sách nhà tuyển dụng (id, tên công ty) hai file phải giống nhau, test của mỗi service sẽ báo nếu lệch.

## Deploy lên AWS

Phần này dành cho lần dựng đầu tiên trên một tài khoản AWS, hoặc dựng lại sau `terraform destroy`. Hạ tầng đang chạy thì chỉ cần
merge vào `main`, xem [CI/CD](#cicd). Giải thích từng thành phần và cách gỡ lỗi: [infra/README.md](infra/README.md).

**Chi phí:** khoảng 2,4 USD mỗi ngày khi bật đủ 4 service. Tắt hết service vẫn tốn khoảng 1,4 USD mỗi ngày, vì RDS và ALB tính
tiền theo giờ kể cả khi không ai dùng ([báo cáo chi phí](docs/cost-report.md)). Làm xong nhớ [tắt hoặc gỡ](#tắt-hoặc-gỡ-hạ-tầng).

Cần có: Terraform từ 1.10, AWS CLI v2, GitHub CLI (`gh`, đã đăng nhập, có quyền admin repo) và tài khoản AWS đã cấu hình SSO
([cách cài](infra/README.md#yêu-cầu)). Các lệnh dưới đây chạy bằng PowerShell, bắt đầu từ thư mục gốc của repo.

**1. Tạo bucket chứa Terraform state** (một lần cho mỗi tài khoản AWS)

```powershell
$env:AWS_PROFILE = "recruitment"
aws sts get-caller-identity          # đúng tài khoản thì mới đi tiếp
cd infra/bootstrap
terraform init
terraform apply
terraform output -raw backend_hcl | Out-File -Encoding ascii ../terraform/backend.hcl
```

**2. Dựng hạ tầng, chưa bật service.** Lúc này ECR chưa có image nên để 0 task.

```powershell
cd ../terraform
Copy-Item terraform.tfvars.example terraform.tfvars
```

Mở `terraform.tfvars`, đặt `services_enabled = false` và thay cả ba trường email bằng địa chỉ thật, viết chữ thường:

| Trường | Dùng để |
|---|---|
| `budget_alert_emails` | Nhận cảnh báo chi phí và cảnh báo CloudWatch |
| `ses_sender_email` | Địa chỉ gửi email thông báo cho ứng viên và nhà tuyển dụng |
| `ses_recipient_emails` | Các địa chỉ được nhận email thông báo. SES đang ở sandbox nên chỉ gửi được tới địa chỉ đã xác minh |

Dùng repo khác thì thêm `github_repository` và
`github_oidc_sub_prefix` ([cách lấy](infra/README.md#deploy-tự-động-github-actions)). Sau đó:

```powershell
terraform init "-backend-config=backend.hcl"
terraform plan
terraform apply                      # tạo cả RDS và CloudFront nên mất nhiều phút
```

**3. Bấm link trong email AWS gửi tới:** *Confirm subscription* để nhận cảnh báo, và link xác minh địa chỉ của SES (hết hạn sau 24 giờ).

**4. Khai báo Variables cho GitHub Actions.** Tạo Environment `aws` ở Settings → Environments, chỉ cho nhánh `main` deploy, rồi chạy:

```powershell
$o = terraform output -json | ConvertFrom-Json
$vars = @{
  AWS_REGION                   = $o.auth.value.region
  AWS_DEPLOY_ROLE_ARN          = $o.cicd.value.deploy_role_arn
  ECS_CLUSTER                  = $o.compute.value.ecs_cluster_name
  FRONTEND_BUCKET              = $o.storage.value.bucket_names.frontend
  CLOUDFRONT_DISTRIBUTION_ID   = $o.cdn.value.distribution_id
  VITE_COGNITO_USER_POOL_ID    = $o.auth.value.user_pool_id
  VITE_COGNITO_CLIENT_ID       = $o.auth.value.app_client_id
  LAMBDA_NOTIFICATION_CONSUMER = $o.messaging.value.function_names.consumer
  LAMBDA_NOTIFICATION_API      = $o.messaging.value.function_names.api
}
foreach ($name in $vars.Keys) { gh variable set $name --env aws --body $vars[$name] }
```

Dựng lại hạ tầng thì phải chạy lại bước này, vì ID của Cognito và CloudFront đã đổi.

**5. Deploy code.** Workflow build image, đẩy lên ECR và tạo bảng trong database:

```powershell
gh workflow run deploy-ecs.yml -f service=all
gh workflow run deploy-frontend.yml
gh run list --limit 5                # chờ cả hai workflow báo success
```

Không cần chạy `deploy-lambda.yml`: Terraform đã đưa code Lambda lên ở bước 2.

**6. Bật service và kiểm tra.** Đổi `services_enabled = true` trong `terraform.tfvars`, rồi:

```powershell
terraform apply
$web = (terraform output -json cdn | ConvertFrom-Json).frontend_url
foreach ($p in "users","jobs","applications","recommendations","notifications") { curl.exe -s -o NUL -w "$p : %{http_code}`n" "$web/api/$p/health" }
$web                                 # mở địa chỉ này trên trình duyệt
```

Task cần vài phút để khởi động. Cả năm dòng phải ra `200`; nếu ra `503`, xem [cách kiểm tra](infra/README.md#chạy-service-ecs-alb-api-gateway).

**7. Nạp dữ liệu mẫu** (tùy chọn): xem mục [Dữ liệu mẫu](#dữ-liệu-mẫu-cho-demo-và-load-test).

### Tắt hoặc gỡ hạ tầng

| Nhu cầu | Lệnh | Còn tốn tiền |
|---|---|---|
| Nghỉ vài ngày | Đặt `services_enabled = false` rồi `terraform apply`, và `aws rds stop-db-instance --db-instance-identifier recruitment-postgres` | ALB, ổ đĩa RDS, Secrets Manager. AWS tự bật lại RDS sau 7 ngày |
| Dùng xong | `terraform destroy` trong `infra/terraform` | Gần như không (còn bucket state) |

`terraform destroy` **xóa hết dữ liệu và không khôi phục được**: database (không tạo snapshot cuối), CV, ảnh và tài khoản Cognito.

## CI/CD

- `ci.yml`: chạy lint (ruff), test, build frontend và build Docker image cho mọi Pull Request.
- `deploy-ecs.yml`: tự chạy khi merge vào `main` có thay đổi trong thư mục service: build image (tag commit SHA) → push ECR → migrate database trên RDS → cập nhật ECS service. Chi tiết: [infra/README.md](infra/README.md#deploy-tự-động-github-actions).
- `deploy-frontend.yml`: merge vào `main` có thay đổi trong `frontend/` thì build và đưa lên S3 + CloudFront (xem `infra/README.md`).
- `deploy-lambda.yml`: merge vào `main` có thay đổi code `services/notification-service` thì đóng gói và cập nhật hai Lambda thông báo (xem `infra/README.md`).

## Thành viên

| Vai trò            | Thành viên                                  | Phụ trách                                                    |
| ------------------ | ------------------------------------------- | ------------------------------------------------------------ |
| A – Core Business  | Đỗ Thị Thanh Thủy (Github: milanevn)        | User, Job Service; màn hình nhà tuyển dụng                   |
| B – Async & Event  | Hồ A Nhật Lưu (Github: YzLow5)              | Application, Recommendation, Notification; màn hình ứng viên |
| C – Cloud & DevOps | Cao Minh Thông (Github: minhthong041)       | Hạ tầng AWS, CI/CD, giám sát; khung frontend & đăng nhập     |
| D – Admin          | Huỳnh Hoàng Quân (Github: HUYNH-HOANG-QUAN) | Khu vực quản trị: khóa tài khoản, kiểm duyệt tin, thống kê   |
