# Hạ tầng AWS (Terraform)

Toàn bộ hạ tầng được quản lý bằng Terraform để có thể dựng lên và gỡ xuống bằng một lệnh, tránh phát sinh chi phí khi không dùng.

| Thư mục | Nội dung | State |
|---|---|---|
| `bootstrap/` | Bucket S3 chứa Terraform state. Chạy **một lần** cho mỗi tài khoản AWS | Local (không commit) |
| `terraform/` | Toàn bộ hạ tầng của dự án | S3 (bucket do `bootstrap/` tạo), khóa bằng `use_lockfile` |

Dựng từ đầu trên một tài khoản mới: làm theo [Deploy lên AWS](../README.md#deploy-lên-aws) trong README gốc. File này giải thích chi tiết từng phần.

## Yêu cầu

- Terraform >= 1.10, AWS CLI v2:
  ```powershell
  winget install Hashicorp.Terraform
  winget install Amazon.AWSCLI
  ```
- Tài khoản AWS cá nhân, đăng nhập CLI bằng IAM Identity Center (không dùng access key của root):
  ```powershell
  aws configure sso          # đặt tên profile, ví dụ: recruitment
  $env:AWS_PROFILE = "recruitment"
  aws sts get-caller-identity
  ```

## Lần đầu: tạo bucket state (chỉ thành viên C, một lần)

```powershell
cd infra/bootstrap
terraform init
terraform plan
terraform apply
terraform output -raw backend_hcl | Out-File -Encoding ascii ../terraform/backend.hcl
```

Bucket có `prevent_destroy`, bật versioning, mã hóa và chặn truy cập public. State của `bootstrap/` nằm trên máy người chạy;
nếu mất, bucket vẫn còn và có thể `terraform import` lại.

## Sử dụng hằng ngày

```powershell
cd infra/terraform
Copy-Item terraform.tfvars.example terraform.tfvars   # điền email nhận cảnh báo và email SES (cả nhóm phải điền giống nhau)
terraform init "-backend-config=backend.hcl"            # lần đầu, hoặc khi đổi provider (PowerShell cần dấu nháy)
terraform plan
terraform apply                                         # chỉ sau khi đã xem plan
```

Mỗi thay đổi hạ tầng đi qua một nhánh `infra/...` và một PR có dán kết quả `terraform plan`.
`terraform.tfvars` và `backend.hcl` đã được `.gitignore`; file `.terraform.lock.hcl` thì **phải commit** để cả nhóm dùng cùng phiên bản provider.

Gỡ toàn bộ hạ tầng (sau buổi bảo vệ, hoặc khi nghỉ dài ngày):

```powershell
terraform destroy
```

`destroy` không xóa bucket state. Muốn xóa hẳn: làm rỗng bucket rồi bỏ `prevent_destroy` trong `bootstrap/main.tf`.

## Hiện có

- Bucket S3 chứa state (thư mục `bootstrap/`)
- AWS Budget: báo khi chi phí thực tế vượt 50%, 80% và khi dự báo vượt 100% ngân sách tháng (mặc định 20 USD)
- ECR repository cho 4 service
- Mạng (`terraform/modules/network`): VPC `10.0.0.0/16` trên 2 AZ, không NAT Gateway, gateway endpoint S3 và DynamoDB (miễn phí)

| Subnet | CIDR | Chứa | Ra Internet |
|---|---|---|---|
| public (2 AZ) | `10.0.0.0/24`, `10.0.1.0/24` | Fargate task (`assign_public_ip = true`) | Qua Internet Gateway |
| private (2 AZ) | `10.0.10.0/24`, `10.0.11.0/24` | ALB internal, VPC Link, RDS | Không |

| Security Group | Chiều vào | Chiều ra |
|---|---|---|
| `recruitment-vpc-link` | Không | ALB:80 |
| `recruitment-alb` | 80 từ VPC Link | ECS:8000 |
| `recruitment-ecs` | 8000 từ ALB và từ chính SG này (Service Connect) | 8000 tới chính SG này, RDS:5432, HTTPS 443 ra Internet (gọi API của AWS) |
| `recruitment-rds` | 5432 từ ECS | Không |

Đánh đổi: Fargate nằm ở subnet public nên mỗi task có public IP và chỉ được bảo vệ bằng Security Group; đổi lại không tốn tiền NAT Gateway.

### Lưu trữ dữ liệu

- **RDS PostgreSQL 16** (`terraform/modules/database/rds.tf`): `db.t4g.micro`, Single-AZ, gp3 20 GB mã hóa, subnet private, không public.
  Mật khẩu master do RDS tự sinh và lưu ở Secrets Manager (`manage_master_user_password`).
- **DynamoDB** (`dynamodb.tf`): `notifications` (GSI `unread-index`) và `recommendation-events`, on-demand, TTL `expires_at`.
  Thiết kế bảng: `docs/db/notification-db.md`, `docs/db/recommendation-db.md`.
- **S3** (`terraform/modules/storage`): `recruitment-{cv,frontend,media}-<account_id>`, chặn truy cập public, mã hóa SSE-S3.
  Bucket `cv` và `media` có CORS (`POST`, `GET`, `HEAD` từ các domain của web (output `cdn.web_origins`) và `http://localhost:5173`)
  để trình duyệt upload thẳng bằng Pre-signed POST; origin khác bị S3 trả 403 ở preflight.
- **ECS cluster** (`terraform/modules/compute`): `recruitment-cluster`, chạy 4 service (xem [Chạy service](#chạy-service-ecs-alb-api-gateway)) và task db-init.

Mỗi service dùng một database và user riêng trên cùng instance RDS (database-per-service):

| Service | Database | User | Secret (Secrets Manager) |
|---|---|---|---|
| user-service | `user_db` | `user_service` | `recruitment/db/user-service` |
| job-service | `job_db` | `job_service` | `recruitment/db/job-service` |
| application-service | `application_db` | `application_service` | `recruitment/db/application-service` |

Secret có các key `username`, `password`, `host`, `port`, `dbname` (điền vào `DB_*` của Django) và `url`
(`postgresql+asyncpg://...`, điền vào `DATABASE_URL` của application-service). ARN lấy từ output `database.db_secret_arns`.

### Task db-init

RDS ở subnet private nên không chạy `psql` từ máy cá nhân được. Task ECS Fargate `recruitment-db-init` (image `postgres:16-alpine`)
chạy trong VPC, tạo user, database và đặt mật khẩu theo `terraform/modules/database/db_init.sql.tftpl`. SQL viết để chạy lại không lỗi.

- `terraform apply` tự chạy task (qua `terraform_data.db_init`) lần đầu và khi task definition hoặc mật khẩu đổi,
  nên máy chạy apply **cần AWS CLI v2** và cùng profile với Terraform (`$env:AWS_PROFILE`).
  Script chạy bằng PowerShell trên Windows, `/bin/sh` trên macOS/Linux.
- Apply chờ task dừng (thường 1–2 phút) rồi kiểm tra exit code: task lỗi thì apply báo lỗi kèm lệnh xem log.
  Xem log khi cần:
  ```powershell
  aws logs tail /ecs/recruitment/db-init --since 30m
  ```
  Đúng khi có đủ 3 lượt `CREATE ROLE` → `ALTER ROLE` → `GRANT ROLE` → `CREATE DATABASE` → `REVOKE` và không có `ERROR`.
- Chạy lại thủ công: `terraform apply "-replace=module.database.terraform_data.db_init"`.

### Xác thực (Cognito)

`terraform/modules/auth`: User Pool `recruitment-users` (gói Lite, miễn phí tới 10.000 MAU), đăng nhập bằng email + mật khẩu,
xác minh email bằng mã (Cognito tự gửi, tối đa 50 email/ngày).

- **Group** `candidate`, `employer`, `admin`: vai trò gốc, xuất hiện trong claim `cognito:groups` của ID token
  và trong claim `groups` (do Pre Token Generation thêm, xem bên dưới).
- **Thuộc tính `custom:role`**: vai trò người dùng chọn lúc đăng ký, **không sửa được** sau đó.
  Custom attribute không đổi tên hay xóa được: muốn đổi phải tạo lại User Pool (mất toàn bộ tài khoản).
- **Lambda trigger** (`modules/auth/lambda.tf`, code ở `services/cognito-triggers/src`, Python 3.12 arm64,
  mỗi function một IAM role, log giữ 7 ngày). `terraform apply` tự đóng gói thư mục `src` và cập nhật code.
  - `recruitment-cognito-pre-sign-up`: từ chối đăng ký khi `custom:role` thiếu hoặc khác `candidate`/`employer`
    (tài khoản sai vai trò sẽ kẹt mãi vì không sửa được). Lỗi trả về client dạng
    `PreSignUp failed with error Vai trò không hợp lệ...`.
  - `recruitment-cognito-post-confirmation`: gán group theo `custom:role` khi xác nhận đăng ký
    (bỏ qua lúc xác nhận quên mật khẩu). Role chỉ có quyền `cognito-idp:AdminAddUserToGroup` trên User Pool này.
  - `recruitment-cognito-pre-token-generation` (event V1, gói Lite chỉ hỗ trợ V1): thêm claim `groups`
    = các group nối bằng dấu phẩy vào ID token. API Gateway ghi claim này vào header `x-user-groups`,
    vì parameter mapping không đọc được claim có dấu hai chấm (`cognito:groups`). Không có group thì
    claim là `none` (luôn có giá trị để header client tự gửi luôn bị ghi đè; service trả 403).
  - Người đăng ký trước khi có trigger không có group: thêm tay bằng
    `aws cognito-idp admin-add-user-to-group` hoặc xóa tài khoản rồi đăng ký lại.
  - Tài khoản thử tạo bằng `aws cognito-idp admin-create-user` phải kèm `custom:role` (Pre Sign-up chặn nếu thiếu),
    và Post-Confirmation không chạy cho tài khoản do admin tạo, nên thêm group bằng `admin-add-user-to-group`.
  - Sau lần `apply` đầu có trigger: đăng nhập lại để lấy ID token mới có claim `groups`
    (token cũ còn hạn tới 15 phút không có claim này).
- **Tạo quản trị viên**: không ai tự đăng ký được vai trò `admin`. Đăng ký một tài khoản ứng viên trên web và xác nhận email,
  rồi chuyển nhóm bằng hai lệnh dưới. Service chỉ nhận tài khoản có đúng một nhóm nên phải bỏ nhóm `candidate`.
  Đăng nhập lại để ID token có nhóm mới. `custom:role` vẫn là `candidate` nhưng không ảnh hưởng phân quyền.

  ```powershell
  aws cognito-idp admin-add-user-to-group --user-pool-id <USER_POOL_ID> --username <EMAIL> --group-name admin
  aws cognito-idp admin-remove-user-from-group --user-pool-id <USER_POOL_ID> --username <EMAIL> --group-name candidate
  ```
- **Đổi email**: email cũ giữ nguyên cho tới khi người dùng nhập mã gửi tới email mới
  (`attributes_require_verification_before_update`), nên claim `email` luôn là email đã xác minh.
- **App client** `recruitment-frontend`: public client cho SPA (không secret), đăng nhập bằng SRP;
  ID/access token 15 phút, refresh token 30 ngày. Đăng xuất thu hồi refresh token, nhưng ID token đã cấp vẫn gọi được
  API tới khi hết hạn (JWT Authorizer không kiểm token bị thu hồi), nên hạn được giữ ngắn.

Giá trị cho frontend và JWT Authorizer:

```powershell
terraform output auth
```

| Output | Dùng cho |
|---|---|
| `user_pool_id` | `VITE_COGNITO_USER_POOL_ID` |
| `app_client_id` | `VITE_COGNITO_CLIENT_ID`, `aud` của JWT Authorizer |
| `issuer_url` | `issuer` của JWT Authorizer (Đợt 2) |
| `region` | `VITE_AWS_REGION` |

### Chạy service (ECS, ALB, API Gateway)

Đường đi của request:

```text
Internet → API Gateway HTTP API → VPC Link → ALB internal :80 → ECS Fargate task :8000
```

- **API Gateway** (`terraform/modules/api`): `recruitment-api`, stage `$default` tự deploy, giới hạn 20 request/giây (đỉnh 50; nâng tạm bằng biến
  `api_rate_limit` khi [load test](../docs/load-test.md)),
  access log ở `/aws/apigateway/recruitment-api`. Mỗi service có 2 route `ANY /api/<tên>` và `ANY /api/<tên>/{proxy+}`
  (riêng `/api/notifications` đi thẳng tới Lambda, xem [Thông báo](#thông-báo-sqs-lambda-ses));
  đường dẫn khác bị API Gateway trả 404. Đường dẫn được giữ nguyên khi chuyển tới service.
- **Xác thực:** mặc định mọi route cần **ID token** Cognito (`Authorization: Bearer <id_token>`), thiếu hoặc sai thì
  API Gateway trả 401, không tới service. API Gateway ghi đè `x-user-sub`, `x-user-email` và `x-user-groups`
  (từ claim `groups` do Pre Token Generation thêm, xem mục Xác thực) từ claims; route công khai xóa cả ba. Route công khai liệt kê trong `terraform/modules/api/routes.json` (`public`),
  lấy đúng các API có `security: []` trong `docs/openapi`.
- **Thêm API công khai:** sửa OpenAPI (`security: []`) **và** thêm route vào `routes.json`. CI (job `terraform`) chạy
  `test_routes.py` để kiểm hai nơi khớp nhau. Nếu đường dẫn chữ cố định cần đăng nhập trùng chỗ `{biến}` của một route
  công khai (ví dụ `/api/jobs/mine` và `GET /api/jobs/{id}`), test sẽ báo; thêm nó vào `protected`.
- **`/api/users/internal/*`, `/api/jobs/internal/*`:** ALB trả 404 (rule priority 5), chỉ gọi được nội bộ qua Service Connect.
- **ALB internal** (`terraform/modules/compute/alb.tf`): ở subnet private, chỉ nhận request từ VPC Link,
  chia theo đường dẫn tới target group của từng service. Health check `GET /api/<tên>/health` phải trả 200.
- **ECS service** (`services.tf`): mỗi service 1 task 0,25 vCPU / 0,5 GB trên **Fargate Spot**,
  log ở `/ecs/recruitment/<service>`, deploy lỗi thì tự quay về bản trước (circuit breaker).
  Terraform tạo revision đầu tiên với image `<repo>:latest`; sau đó workflow deploy đăng ký revision mới với image tag là commit SHA
  (xem [Deploy tự động](#deploy-tự-động-github-actions)).

| Service | Đường dẫn | Biến môi trường | Từ Secrets Manager |
|---|---|---|---|
| user-service | `/api/users` | `DJANGO_DEBUG=false`, `DJANGO_ALLOWED_HOSTS=*`, `DB_PORT`, `JOB_SERVICE_URL` | `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DJANGO_SECRET_KEY`, `INTERNAL_API_TOKEN` |
| job-service | `/api/jobs` | như user-service, nhưng `USER_SERVICE_URL` thay cho `JOB_SERVICE_URL` | như user-service |
| application-service | `/api/applications` | `AWS_REGION`, `JOB_SERVICE_URL`, `USER_SERVICE_URL`, `CV_BUCKET_NAME`, `MEDIA_BUCKET_NAME`, `MEDIA_BASE_URL`, `SQS_QUEUE_URL` | `DATABASE_URL` (key `url`), `INTERNAL_API_TOKEN` |
| recommendation-service | `/api/recommendations` | `AWS_REGION`, `EVENTS_TABLE_NAME`, `JOB_SERVICE_URL`, `USER_SERVICE_URL` | `INTERNAL_API_TOKEN` |

`DJANGO_SECRET_KEY` do Terraform sinh ngẫu nhiên, lưu ở `recruitment/app/<service>/django-secret-key`; `INTERNAL_API_TOKEN`
ở `recruitment/app/internal-api-token` (xem [Gọi nội bộ](#gọi-nội-bộ-giữa-các-service-ecs-service-connect)).
Quyền: execution role `recruitment-ecs-execution` chỉ đọc các secret trên; mỗi service có task role riêng
`recruitment-<tên>-task`: application có `s3:PutObject` vào `cv/*` (bucket CV), `avatars/*`, `logos/*` (bucket ảnh),
`s3:GetObject` trên `cv/*` và `s3:ListBucket` trên bucket CV (kiểm tra CV khi nộp, link tải CV), cùng `sqs:SendMessage` trên hàng đợi sự kiện; recommendation có quyền trên bảng
`recommendation-events`; user, job không có quyền AWS. Pre-signed URL ký bằng task role nên thiếu quyền là S3 trả 403.

URL của API (điền vào `VITE_API_BASE_URL` của frontend):

```powershell
(terraform output -json api | ConvertFrom-Json).api_endpoint
```

Kiểm tra cả 4 service, mỗi dòng phải ra `200`:

```powershell
$api = (terraform output -json api | ConvertFrom-Json).api_endpoint
foreach ($p in "users","jobs","applications","recommendations") { curl.exe -s -o NUL -w "$p : %{http_code}`n" "$api/api/$p/health" }
```

**Đẩy image lên ECR thủ công** (chỉ khi không dùng được workflow deploy; ECR repository phải có trước):

```powershell
$registry = (aws sts get-caller-identity --query Account --output text) + ".dkr.ecr.ap-southeast-1.amazonaws.com"
$pw = aws ecr get-login-password --region ap-southeast-1
docker login --username AWS --password $pw $registry     # không pipe vào --password-stdin trong PowerShell 5.1: lỗi 400
foreach ($s in "user-service","job-service","application-service","recommendation-service") {
  docker build --platform linux/amd64 --provenance=false -t "$registry/${s}:latest" "../../services/$s"
  docker push "$registry/${s}:latest"
}
```

**Tắt/bật task** (biến `services_enabled`, mặc định `true`):

```powershell
terraform apply "-var=services_enabled=false"   # khi nghỉ: cả 4 service về 0 task, API trả 503
terraform apply "-var=services_enabled=true"    # làm việc tiếp: mỗi service lên lại 1 task
```

Lệnh `terraform apply` không kèm `-var` sẽ theo giá trị trong `terraform.tfvars`. Muốn giữ trạng thái tắt lâu dài thì đặt
`services_enabled = false` trong file đó. Biến cũ `service_desired_count` không còn tác dụng: nếu `terraform.tfvars` chỉ có dòng
này, Terraform chỉ cảnh báo rồi **bật cả 4 service**.

Khi service không lên (`runningCount = 0` hoặc target `unhealthy`):

```powershell
aws ecs describe-services --cluster recruitment-cluster --services user-service --query "services[0].events[:5].message"
aws logs tail /ecs/recruitment/user-service --since 15m
aws logs tail /aws/apigateway/recruitment-api --since 15m   # integrationError cho biết lỗi ở VPC Link hay ALB
```

### Auto Scaling (ECS)

`terraform/modules/compute/autoscaling.tf` để AWS giữ số task của mỗi service trong khoảng tối thiểu – tối đa:

| Service | Số task | Tự tăng giảm |
|---|---|---|
| job-service, application-service | 1 – 3 | Có, giữ CPU trung bình quanh 60% |
| user-service, recommendation-service | 1 | Không |

- Đổi khoảng bằng biến `autoscaling_min_capacity` (1 – 2) và `autoscaling_max_capacity` (tối đa 3). Mỗi task application-service
  mở tới 15 kết nối database, nên tăng số task thì xem biểu đồ "RDS: số kết nối".
- Terraform không quản lý `desired_count` nữa: `terraform apply` không ghi đè số task Auto Scaling đang đặt.
- AWS tự tạo và quản lý các alarm `TargetTracking-*`, không sửa hay xóa tay. Lúc ít tải, alarm CPU thấp ở trạng thái `ALARM` là
  bình thường và không gửi email.
- Số task xem ở biểu đồ "ECS: số task" trên [dashboard](#giám-sát-cloudwatch-sns). Giảm task chậm hơn tăng task: cần CPU thấp
  một lúc (khoảng 15 phút).

Xem lịch sử tăng giảm và lý do:

```powershell
aws application-autoscaling describe-scaling-activities --service-namespace ecs --query "ScalingActivities[:10].[StartTime,ResourceId,Description,Cause]" --output table
```

### Gọi nội bộ giữa các service (ECS Service Connect)

- Namespace Cloud Map loại HTTP `recruitment` (không tạo hosted zone Route 53). Mỗi service đăng ký tên Cloud Map `<tên>`
  (`user`, `job`, ...) và tên gọi `<tên>-service:8000`, trỏ tới port mapping `http` của container.
- Service gọi nhau bằng `http://<tên>-service:8000`: request đi qua proxy Envoy do ECS chèn vào task, **không** qua ALB
  hay API Gateway, nên không có header `x-user-*`. Log của proxy nằm trong log group của service, prefix `service-connect`.
- Chỉ task thuộc service bật Service Connect mới phân giải được các tên này; task db-init và task migrate thì không.
- SG `recruitment-ecs` mở cổng 8000 giữa các task trong cùng SG.

| Biến | Giá trị trên AWS | Service |
|---|---|---|
| `JOB_SERVICE_URL` | `http://job-service:8000` | user, application, recommendation |
| `USER_SERVICE_URL` | `http://user-service:8000` | job, application, recommendation |
| `INTERNAL_API_TOKEN` | secret `recruitment/app/internal-api-token` (Terraform sinh, 48 ký tự) | user, job kiểm tra; application, recommendation gửi header `X-Internal-Token` |

Kiểm tra service đã đăng ký (mỗi service 1 instance khi chạy 1 task; `list-services` của namespace HTTP luôn hiện số instance rỗng):

```powershell
foreach ($s in "user","job","application","recommendation") { "$s : " + (aws servicediscovery discover-instances --namespace-name recruitment --service-name $s --query "length(Instances)") }
```

Đổi token (task chỉ đọc secret lúc khởi động, nên phải khởi động lại cả 4 service; trong lúc rollout có thể bị 403):

```powershell
terraform apply "-replace=module.compute.random_password.internal_api_token"
foreach ($s in "user-service","job-service","application-service","recommendation-service") { aws ecs update-service --cluster recruitment-cluster --service $s --force-new-deployment --query "service.serviceName" }
```

### Mở shell trong container (ECS Exec)

Dùng để kiểm tra gọi nội bộ hoặc gỡ lỗi trên AWS. Mặc định **tắt**; chỉ bật khi cần rồi tắt ngay sau đó.

1. Cài Session Manager plugin (một lần), mở cửa sổ PowerShell mới rồi kiểm tra bằng `session-manager-plugin --version`:
   ```powershell
   winget install --id Amazon.SessionManagerPlugin -e
   ```
2. Bật: `terraform apply "-var=enable_ecs_exec=true"`. Lệnh này bật `enable_execute_command` và thêm quyền `ssmmessages:*`
   (policy `ecs-exec`) vào task role. Task đang chạy phải khởi động lại mới nhận:
   ```powershell
   aws ecs update-service --cluster recruitment-cluster --service application-service --force-new-deployment --query "service.serviceName"
   aws ecs wait services-stable --cluster recruitment-cluster --services application-service
   ```
3. Mở shell:
   ```powershell
   $t = aws ecs list-tasks --cluster recruitment-cluster --service-name application-service --query "taskArns[0]" --output text
   aws ecs execute-command --cluster recruitment-cluster --task $t --container app --interactive --command "sh"
   ```
   Ví dụ, trong shell của application-service:
   `python -c "import httpx; print(httpx.get('http://job-service:8000/api/jobs/health').text)"`.
4. Tắt: `terraform apply` (không kèm `-var=enable_ecs_exec=true`). Quyền bị gỡ ngay nên không mở shell được nữa.

### Thông báo (SQS, Lambda, SES)

`terraform/modules/messaging` tạo luồng thông báo khi có sự kiện hồ sơ (định dạng: `docs/events`):

```text
application-service → SQS recruitment-application-events → Lambda consumer → DynamoDB notifications + email SES
                                  └─ lỗi 3 lần → recruitment-application-events-dlq
Web → API Gateway /api/notifications (JWT) → Lambda api → DynamoDB notifications
```

- **Hàng đợi:** message lỗi được giao lại sau 90 giây, nhận 3 lần vẫn lỗi thì vào DLQ (giữ 14 ngày).
  Visibility timeout (90 giây) phải gấp ít nhất 6 lần timeout của Lambda consumer (15 giây): đổi một bên thì đổi cả hai.
- **Lambda** `recruitment-notification-consumer` và `recruitment-notification-api` (Python 3.12 arm64, không gắn VPC, log giữ 7 ngày)
  dùng chung code ở `services/notification-service/src`. Consumer chạy tối đa 2 bản cùng lúc vì tài khoản chỉ có 10 suất Lambda
  và SES sandbox chỉ gửi 1 email/giây.
- **Code Lambda:** Terraform chỉ đưa code lên lần đầu, sau đó workflow `deploy-lambda.yml` cập nhật
  (`ignore_changes` trên gói zip). Timeout, biến môi trường, quyền vẫn do Terraform quản lý.
- **Quyền:** mỗi Lambda một role. Consumer chỉ gửi được email từ `ses_sender_email` (điều kiện `ses:FromAddress`).
- **SES đang ở sandbox:** 200 email/ngày, địa chỉ gửi và nhận đều phải xác minh. Thêm địa chỉ vào `ses_recipient_emails`
  trong `terraform.tfvars`, `apply`, rồi bấm link AWS gửi tới hộp thư đó (hết hạn sau 24 giờ). Cả nhóm phải điền danh sách
  **giống nhau**, nếu không `apply` của người này sẽ xóa địa chỉ của người kia. Người nhận chưa xác minh vẫn có thông báo
  trên web, chỉ không có email (`email_status = FAILED`).
- **API:** `GET /api/notifications/health` công khai, các route còn lại cần ID token.

Kiểm tra và gỡ lỗi:

```powershell
aws sesv2 list-email-identities --query "EmailIdentities[].[IdentityName,SendingEnabled]" --output table
aws logs tail /aws/lambda/recruitment-notification-consumer --since 15m
$dlq = (terraform output -json messaging | ConvertFrom-Json).events_dlq_url
aws sqs get-queue-attributes --queue-url $dlq --attribute-names ApproximateNumberOfMessages --output text
```

Sửa xong lỗi thì đưa message từ DLQ về lại hàng đợi chính:

```powershell
$arn = aws sqs get-queue-attributes --queue-url $dlq --attribute-names QueueArn --query "Attributes.QueueArn" --output text
aws sqs start-message-move-task --source-arn $arn
```

### Giám sát (CloudWatch, SNS)

`terraform/modules/monitoring` tạo một dashboard, 7 alarm và SNS topic `recruitment-alerts` gửi email khi alarm bật (`ALARM`) và khi
trở lại bình thường (`OK`).
Log của API Gateway, ECS và Lambda đều giữ 7 ngày.

Mở dashboard (API Gateway, ECS, RDS, SQS/DLQ, Lambda và trạng thái các alarm; dùng lại khi load test):

```powershell
(terraform output -json monitoring | ConvertFrom-Json).dashboard_url
```

| Alarm | Bật khi | Kiểm tra trước tiên |
|---|---|---|
| `recruitment-api-5xx` | Từ 5 lỗi 5xx trong 5 phút | Service có đang chạy không, log API Gateway và log service |
| `recruitment-api-latency-p95` | p95 trên 2 giây trong 2 trên 3 khoảng 5 phút gần nhất | CPU của service; CPU và số kết nối của RDS |
| `recruitment-<service>-cpu` (4 alarm) | CPU trung bình trên 80% trong 10 phút | Số request, số task |
| `recruitment-events-dlq` | DLQ có ít nhất 1 message | Log Lambda consumer, xem [Thông báo](#thông-báo-sqs-lambda-ses) |

- **Email nhận cảnh báo** lấy từ `budget_alert_emails` trong `terraform.tfvars`. Sau khi `apply`, mỗi người phải bấm
  **Confirm subscription** trong email của AWS Notifications (kiểm tra cả thư mục spam); chưa xác nhận thì không nhận được gì.
  Đừng bấm link *unsubscribe* ở cuối email cảnh báo: địa chỉ đó sẽ bị gỡ khỏi topic.
- **Khi `services_enabled = false`** mà vẫn có người mở web, API trả 503 nên `recruitment-api-5xx` có thể bật. Đó là bình thường.
- **Biểu đồ lỗi Lambda không tính message hỏng:** consumer báo lỗi từng message (`ReportBatchItemFailures`) nên lần chạy vẫn
  tính là thành công. Message hỏng xem ở DLQ.
- **Alarm DLQ** giữ nguyên trạng thái khi thiếu số liệu, vì hàng đợi không hoạt động quá 6 giờ sẽ ngừng gửi số liệu. Sau khi dọn
  DLQ, alarm tự về OK sau vài phút và gửi email báo đã hết.

Xem trạng thái alarm và những email đã xác nhận (chưa xác nhận hiện `PendingConfirmation`):

```powershell
aws cloudwatch describe-alarms --alarm-name-prefix recruitment- --query "MetricAlarms[].[AlarmName,StateValue]" --output table
$topic = (terraform output -json monitoring | ConvertFrom-Json).alerts_topic_arn
aws sns list-subscriptions-by-topic --topic-arn $topic --query "Subscriptions[].[Endpoint,SubscriptionArn]" --output table
```

Thử gửi email cảnh báo mà không cần gây lỗi thật (alarm tự về trạng thái đúng ở lần đánh giá sau,
nên mỗi người nhận 2 email: `ALARM` rồi `OK`):

```powershell
aws cloudwatch set-alarm-state --alarm-name recruitment-api-5xx --state-value ALARM --state-reason "Thu gui email"
```

### Web frontend (CloudFront)

`terraform/modules/cdn` tạo một CloudFront distribution cho web React (`PriceClass_200`, domain `*.cloudfront.net`):

| Đường dẫn | Đi tới | Cache |
|---|---|---|
| `/api/*` | API Gateway (giữ nguyên `Authorization`, query string) | Không |
| `/media/*` | bucket `recruitment-media-*` (ảnh avatar, logo), đọc qua Origin Access Control riêng | Có (key chứa UUID, ảnh mới luôn có key mới) |
| còn lại | bucket `recruitment-frontend-*`, đọc qua Origin Access Control | Có (`assets/` 1 năm, `index.html` luôn hỏi lại) |

- Web và API cùng domain nên **không cần CORS**; bản build để trống `VITE_API_BASE_URL`, giống chạy local với Vite proxy.
- CloudFront Function `recruitment-spa-rewrite` đổi đường dẫn không có phần mở rộng (`/jobs/123`) thành `/index.html`
  để F5 vẫn ra app. Không dùng trang lỗi 403/404 → `index.html` vì sẽ biến lỗi JSON của `/api/*` thành HTML.
  Test: `node --test terraform/modules/cdn/*.test.mjs` (chạy trong CI).
- Bucket vẫn chặn truy cập công khai; bucket policy chỉ cho đúng distribution này đọc.
- **Ảnh avatar, logo** đi qua `/media/*` của cùng distribution. Key trong bucket là `avatars/<sub>/...`, `logos/<sub>/...`
  (không có tiền tố `media/`), nên CloudFront Function `recruitment-media-strip-prefix` bỏ `/media` trước khi gửi sang S3
  (`/media/avatars/a.png` → key `avatars/a.png`). Bucket ảnh cũng chặn truy cập công khai, chỉ distribution này được `GetObject`;
  key không tồn tại trả 403 (CloudFront không có `ListBucket`).
- `MEDIA_BASE_URL` của application-service là `https://<domain>/media` (output `cdn.media_base_url`, dùng tạo `public_url` khi upload);
  bản build frontend đặt `VITE_MEDIA_BASE_URL=/media` (cùng domain, trong `deploy-frontend.yml`).

URL web và ID distribution:

```powershell
terraform output -json cdn | ConvertFrom-Json | Select-Object frontend_url, media_base_url, distribution_id
```

#### Tên miền riêng

Biến `domain_name` mặc định là `jobstream.cv` (không cần khai báo trong `terraform.tfvars`, để thành viên nào apply cũng không xóa mất tên miền). Khi có tên miền, `terraform/modules/cdn/domain.tf` tạo thêm:

- Hosted zone Route 53 cho tên miền (0,5 USD/tháng), bản ghi alias `A`, `AAAA` cho tên miền chính và `www` trỏ về distribution.
- Chứng chỉ ACM ở `us-east-1` (CloudFront chỉ nhận chứng chỉ ở vùng này) cho tên miền chính và `www`, xác thực qua DNS.
- Distribution nhận hai tên miền làm alias, dùng SNI và TLS 1.2 trở lên. Domain `*.cloudfront.net` vẫn mở được.

`cdn.frontend_url` chuyển sang `https://<domain_name>` (link trong email thông báo dùng URL này); CORS của bucket upload
nhận cả tên miền riêng, `www` và domain CloudFront. `MEDIA_BASE_URL` giữ domain CloudFront nên không phải deploy lại ECS.

Chứng chỉ chỉ được cấp khi nhà đăng ký đã trỏ nameserver sang Route 53, nên **lần đầu apply hai bước**:

```powershell
# Bước 1: chỉ tạo hosted zone, lấy 4 nameserver
terraform apply "-target=module.cdn.aws_route53_zone.main[0]"
terraform output -json cdn | ConvertFrom-Json | Select-Object -ExpandProperty name_servers
```

Khai báo 4 nameserver đó ở trang quản lý tên miền (thay nameserver mặc định), rồi chờ DNS cập nhật:

```powershell
Resolve-DnsName jobstream.cv -Type NS -Server 8.8.8.8   # thấy awsdns-... là xong
```

```powershell
# Bước 2: tạo chứng chỉ, chờ ACM cấp (thường vài phút), gắn tên miền vào CloudFront (5–10 phút)
terraform apply
```

Bỏ tên miền: đặt `domain_name = ""` rồi apply; distribution quay về chứng chỉ `*.cloudfront.net`, hosted zone bị xóa.

**Lưu ý khi `terraform destroy`:** hosted zone bị xóa theo. Lần apply sau Route 53 cấp **bộ nameserver khác**, nên phải
khai báo lại ở nhà đăng ký và làm lại hai bước ở trên; nếu chưa khai báo mà apply toàn bộ thì bước chờ chứng chỉ
(`aws_acm_certificate_validation`) treo tới hết thời gian chờ (khoảng 75 phút) rồi báo lỗi. Muốn bật lại nhanh mà chưa cần tên miền,
apply với `-var=domain_name=""`.

### Deploy tự động (GitHub Actions)

Workflow `.github/workflows/deploy-ecs.yml` tự chạy khi merge vào `main` có thay đổi trong `services/<tên>-service/`
(chỉ deploy service có thay đổi; sửa chính workflow thì deploy cả 4). Chạy tay:

```powershell
gh workflow run deploy-ecs.yml -f service=all      # hoặc -f service=job-service
```

Mỗi service đi qua các bước:

1. Build image, push lên ECR với 2 tag: commit SHA và `latest`.
2. Lấy revision mới nhất của task definition (`recruitment-<tên>-service`), chỉ thay image sang tag SHA, đăng ký revision mới.
3. **Migrate database**: chạy một task Fargate bằng chính image mới, cùng subnet/SG với service, ghi đè lệnh
   (`python manage.py migrate --noinput` cho user/job, `alembic upgrade head` cho application; recommendation bỏ qua).
   Log migrate in ra trong workflow; exit code khác 0 thì dừng, không deploy.
4. Cập nhật service sang revision mới, chờ ổn định, rồi kiểm tra service đang chạy đúng revision đó (không bị circuit breaker rollback).

Workflow đăng nhập AWS bằng **GitHub OIDC** (`terraform/modules/cicd`), không có access key nào lưu trên GitHub:

- Role `recruitment-github-deploy` chỉ cho job thuộc GitHub Environment `aws` của repo này assume.
  Environment `aws` chỉ cho nhánh `main` chạy (Settings → Environments → aws → Deployment branches).
- Repo bật *immutable subject* nên claim `sub` có kèm ID owner/repo, ví dụ
  `repo:<owner>@<owner_id>/<repo>@<repo_id>:environment:aws`. Biến `github_oidc_sub_prefix` phải khớp; lấy giá trị bằng:
  ```powershell
  gh api repos/minhthong041/recruitment-cloud-platform/actions/oidc/customization/sub --jq .sub_claim_prefix
  ```
  Sai giá trị này thì workflow báo `Not authorized to perform sts:AssumeRoleWithWebIdentity`.
- Quyền tối thiểu: push 4 repository ECR, đăng ký task definition, chạy task migrate trên `recruitment-cluster`,
  cập nhật 4 service, `iam:PassRole` cho execution/task role của service, đọc log của service, xem trạng thái RDS.
- Variables của Environment `aws`: `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN` (`terraform output cicd`), `ECS_CLUSTER`;
  cho frontend thêm `FRONTEND_BUCKET` (`terraform output storage`, khóa `frontend`) và `CLOUDFRONT_DISTRIBUTION_ID` (`terraform output cdn`).
  Đăng nhập Cognito trên web cần thêm `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` (`terraform output auth`,
  khóa `user_pool_id`, `app_client_id`); thiếu hai biến này thì trang đăng nhập báo "Chưa cấu hình Cognito".

Workflow `.github/workflows/deploy-frontend.yml` tự chạy khi merge vào `main` có thay đổi trong `frontend/`:
build, đồng bộ `dist/` lên bucket frontend (xóa file cũ), rồi xóa cache CloudFront. Role deploy chỉ có thêm quyền
liệt kê/ghi/xóa object trong bucket frontend và tạo invalidation trên đúng distribution của web (policy `deploy-frontend`).

Workflow `.github/workflows/deploy-lambda.yml` tự chạy khi merge vào `main` có thay đổi trong `services/notification-service/src/`
hoặc `requirements.txt`: đóng gói zip rồi cập nhật code hai Lambda thông báo. Cần Variables `LAMBDA_NOTIFICATION_CONSUMER`,
`LAMBDA_NOTIFICATION_API` (`terraform output messaging`, khóa `function_names`). Role deploy chỉ có thêm quyền
`lambda:UpdateFunctionCode`, `lambda:GetFunctionConfiguration` trên hai Lambda này (policy `deploy-lambda`).

Lưu ý:

- ECS service có `ignore_changes = [task_definition]`: `terraform apply` không kéo service về revision `:latest` của Terraform.
  Đổi cấu hình task definition bằng Terraform (biến môi trường, secret, CPU) sẽ **chỉ có hiệu lực ở lần deploy kế tiếp**;
  muốn áp dụng ngay thì chạy workflow bằng tay.
- RDS phải đang chạy khi deploy (task migrate cần kết nối DB). Bước đầu của job `deploy` kiểm tra trạng thái RDS;
  nếu đang stop thì dừng ngay với thông báo rõ ràng: bật RDS (`aws rds start-db-instance --db-instance-identifier recruitment-postgres`),
  chờ `available` rồi bấm **Re-run failed jobs**.
- Migration chỉ được mở rộng schema (xem `CONTRIBUTING.md`): migrate chạy trước khi thay task, nên code cũ chạy trên schema mới.
- Khi `services_enabled = false`, workflow vẫn migrate, đăng ký revision mới và `update-service`; lần bật task sau chạy đúng image mới.
- Rollback: `workflow_dispatch` luôn chạy trên đầu nhánh `main` (Environment `aws` chỉ cho `main`), nên không chọn được commit cũ.
  Thay vào đó, mở lần chạy cũ trong tab Actions và bấm **Re-run all jobs** (chạy lại đúng commit đó), hoặc trỏ service về revision trước:
  `aws ecs update-service --cluster recruitment-cluster --service <tên>-service --task-definition recruitment-<tên>-service:<revision>`.
  Re-run cũng chạy lại migrate của commit cũ; migrate Django/Alembic không tự hạ phiên bản schema, nên migration cần tương thích với code cũ.
- ECR chỉ giữ 10 image gần nhất mỗi repository (lifecycle policy), nên chỉ rollback được về khoảng 10 lần deploy gần nhất.

## Lưu ý chi phí

- RDS chạy **Single-AZ** cỡ nhỏ khi phát triển; chỉ bật Multi-AZ khi demo. Ước tính khoảng 15 USD/tháng, cộng 4 secret khoảng 1,6 USD/tháng.
  Secret token nội bộ thêm khoảng 0,4 USD/tháng. Service Connect không tính phí riêng; proxy Envoy dùng chung CPU/RAM của task.
- Stop RDS khi nghỉ vài ngày: AWS tự bật lại sau 7 ngày, nên nghỉ lâu hơn thì `terraform destroy`.
- NAT Gateway tính phí theo giờ: môi trường dev đặt Fargate ở public subnet (Security Group chỉ nhận traffic từ ALB).
- Phần chạy service (nếu bật cả tháng): ALB khoảng 20 USD, 4 task Fargate Spot khoảng 14 USD, 4 public IPv4 khoảng 15 USD,
  2 secret Django khoảng 0,8 USD. API Gateway HTTP API khoảng 1 USD mỗi triệu request, VPC Link không tính phí.
- CloudFront: gói miễn phí vĩnh viễn 1 TB dữ liệu và 10 triệu request mỗi tháng, đồ án dùng không hết; distribution không tính phí theo giờ.
- Khi không làm việc: `terraform apply "-var=services_enabled=false"` và stop RDS. ALB vẫn tính phí theo giờ;
  nghỉ nhiều ngày thì `terraform destroy`.
- AWS Budget tính theo mức dùng thật, không trừ credit, và chỉ **cảnh báo**, không tự tắt tài nguyên. Nhận email cảnh báo thì kiểm tra Cost Explorer ngay.
- Email nhận cảnh báo của Budget không cần xác nhận, nhưng nên kiểm tra thư mục spam lần đầu.
