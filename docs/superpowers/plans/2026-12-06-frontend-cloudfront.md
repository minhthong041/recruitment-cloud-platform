# Việc 14 – Deploy frontend lên S3 và CloudFront – Kế hoạch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web React chạy qua một URL CloudFront, `/api/*` đi qua cùng distribution tới API Gateway, workflow tự deploy khi merge.

**Architecture:** Module Terraform mới `modules/cdn` tạo một distribution hai origin (bucket `frontend` qua OAC; API Gateway không cache) và một CloudFront Function đổi đường dẫn SPA về `/index.html`. Role OIDC deploy được thêm quyền ghi bucket và xóa cache. Workflow `deploy-frontend.yml` bật tự chạy.

**Tech Stack:** Terraform (AWS provider ~> 6.0), CloudFront Functions (cloudfront-js-2.0), GitHub Actions, Node 22 (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-06-frontend-cloudfront-design.md`

## Global Constraints

- Chỉ `terraform plan`; `apply`, `gh variable set`, bật service ECS: chỉ khi người dùng đồng ý trong chat.
- Không in/commit `terraform.tfvars`, account ID, ID thật của resource (che trong PR và output gửi người dùng).
- PowerShell: nạp lại PATH Machine+User và `$env:AWS_PROFILE='recruitment'` trước lệnh terraform/aws.
- Plan an toàn: `plan -out` vào scratchpad → `apply` planfile → `plan` lại phải "No changes" → xóa planfile.
- Commit Conventional Commits tiếng Việt, scope `infra`/`cicd`/`frontend`; không thêm dòng ghi công Claude.
- Không dùng `custom_error_response` 403/404 → `index.html` trên distribution.
- `VITE_API_BASE_URL` của bản build CloudFront để trống.

## Review Focus

- Đường dẫn có dấu chấm nhưng là route SPA (ví dụ `/jobs/v1.2`) sẽ không được đổi: chấp nhận (ID của dự án là UUID) — test ghi rõ hành vi.
- `/api/...` không bao giờ bị Function đổi sang `index.html` (Function chỉ gắn vào behavior mặc định) — kiểm tra bằng `curl` sau apply.
- Header `Authorization` và query string tới được API Gateway — origin request policy `AllViewerExceptHostHeader`; kiểm tra `curl "/api/jobs/health?x=1"` sau apply.
- F5 ở trang sâu (`/employer/jobs/123/edit`) trả app chứ không 403 — test Function + kiểm tra sau apply.
- Deploy mới hiện ngay, không bị `index.html` cũ trong cache trình duyệt — `index.html` gửi kèm `Cache-Control: no-cache`.

---

### Task 1: CloudFront Function đổi đường dẫn SPA

**Files:**
- Create: `infra/terraform/modules/cdn/spa_rewrite.js`
- Create: `infra/terraform/modules/cdn/spa_rewrite.test.mjs`
- Modify: `.github/workflows/ci.yml` (job `terraform`: thêm bước chạy test Function)

**Interfaces:**
- Produces: file `spa_rewrite.js` khai báo `function handler(event)` (cloudfront-js-2.0, không `export`), Task 2 đọc bằng `file("${path.module}/spa_rewrite.js")`.

- [ ] **Step 1: Viết test** `spa_rewrite.test.mjs` (node:test): đọc file, lấy handler bằng `new Function(code + "\nreturn handler;")()`, gọi với `{ request: { uri } }`:
  - `/` → `/` (để `default_root_object` lo)
  - `/jobs/123` → `/index.html`
  - `/employer/jobs/5f0c6a52-0000-4000-8000-000000000001/edit` → `/index.html`
  - `/assets/index-abc.js` → giữ nguyên
  - `/favicon.ico` → giữ nguyên
  - `/jobs/v1.2` → giữ nguyên (hành vi đã chấp nhận, ghi comment trong test)
- [ ] **Step 2:** `node --test infra/terraform/modules/cdn/` → FAIL (chưa có file).
- [ ] **Step 3:** Viết `handler(event)`: nếu `uri !== "/"` và đoạn cuối sau `/` không chứa `.` thì đặt `request.uri = "/index.html"`; trả `request`. Chỉ dùng cú pháp cloudfront-js-2.0 hỗ trợ.
- [ ] **Step 4:** `node --test infra/terraform/modules/cdn/` → PASS.
- [ ] **Step 5:** Trong `ci.yml` job `terraform` thêm `actions/setup-node@v4` (node 22) nếu job chưa có node, và bước `node --test terraform/modules/cdn/` (working-directory của job là `infra`).
- [ ] **Step 6:** Commit `feat(infra): CloudFront Function đổi đường dẫn SPA về index.html`.

### Task 2: Module `cdn` và gắn vào root

**Files:**
- Modify: `infra/terraform/modules/storage/outputs.tf` (thêm output)
- Create: `infra/terraform/modules/cdn/{main.tf,variables.tf,outputs.tf,versions.tf}`
- Modify: `infra/terraform/main.tf` (module "cdn", sửa comment danh sách module), `infra/terraform/outputs.tf` (output "cdn")

**Interfaces:**
- Consumes: `spa_rewrite.js` (Task 1); `module.storage.bucket_names["frontend"]`, `bucket_arns["frontend"]`; `module.api.api_endpoint` (dạng `https://<id>.execute-api.<region>.amazonaws.com`).
- Produces: storage output `bucket_regional_domain_names` (map theo mục đích). Module `cdn` biến vào: `project_name`, `frontend_bucket_name`, `frontend_bucket_arn`, `frontend_bucket_regional_domain_name`, `api_endpoint` (string). Output: `distribution_id`, `distribution_arn`, `distribution_domain_name`, `frontend_url` (`https://<domain>`). Task 3 dùng `module.cdn.distribution_arn`.

- [ ] **Step 1:** Thêm output `bucket_regional_domain_names` vào storage.
- [ ] **Step 2:** Viết module `cdn`:
  - `aws_cloudfront_origin_access_control` (s3, sigv4, always).
  - `aws_cloudfront_function` runtime `cloudfront-js-2.0`, `publish = true`, code từ file.
  - Data source managed policies theo tên: cache `Managed-CachingOptimized`, `Managed-CachingDisabled`; origin request `Managed-AllViewerExceptHostHeader`.
  - Distribution: `enabled`, `is_ipv6_enabled`, `default_root_object = "index.html"`, `price_class = "PriceClass_200"`, chứng chỉ mặc định, không geo restriction.
    - Origin `frontend`: regional domain + OAC.
    - Origin `api`: domain = `api_endpoint` bỏ `https://`; `custom_origin_config` https-only, TLSv1.2, cổng 443.
    - Default behavior → `frontend`, GET/HEAD(/OPTIONS), `redirect-to-https`, CachingOptimized, gắn Function `viewer-request`, `compress = true`.
    - Ordered behavior `/api/*` → `api`, mọi method, `redirect-to-https`, CachingDisabled + AllViewerExceptHostHeader, không Function.
  - `aws_s3_bucket_policy` cho bucket `frontend`: `s3:GetObject` từ principal `cloudfront.amazonaws.com`, điều kiện `AWS:SourceArn` = ARN distribution.
- [ ] **Step 3:** Gọi `module "cdn"` trong root `main.tf`, thêm output `cdn`.
- [ ] **Step 4:** `terraform fmt -recursive`, `terraform init -upgrade=false`, `terraform validate` → "Success".
- [ ] **Step 5:** `terraform plan -out <scratchpad>/tf14.plan` → chỉ thêm resource mới (OAC, function, distribution, bucket policy); không destroy/replace gì. Ghi tóm tắt (không ID thật).
- [ ] **Step 6:** Commit `feat(infra): CloudFront cho frontend, /api/* chuyển tới API Gateway`.

### Task 3: Quyền deploy frontend cho role OIDC

**Files:**
- Modify: `infra/terraform/modules/cicd/{variables.tf,main.tf}`, `infra/terraform/main.tf`

**Interfaces:**
- Consumes: `module.storage.bucket_arns["frontend"]`, `module.cdn.distribution_arn`.
- Produces: biến cicd `frontend_bucket_arn`, `cloudfront_distribution_arn`; policy riêng `aws_iam_role_policy.deploy_frontend` (tên `deploy-frontend`) để không trộn với `deploy-ecs`.

- [ ] **Step 1:** Policy document: `FrontendList` (`s3:ListBucket` trên bucket ARN), `FrontendWrite` (`s3:PutObject`, `s3:DeleteObject` trên `bucket/*`), `InvalidateCache` (`cloudfront:CreateInvalidation` trên distribution ARN).
- [ ] **Step 2:** `fmt`, `validate`, `plan` → thêm đúng 1 role policy, ngoài các thay đổi của Task 2.
- [ ] **Step 3:** Commit `feat(cicd): cho role GitHub deploy ghi bucket frontend và xóa cache CloudFront`.

### Task 4: Workflow và tài liệu

**Files:**
- Modify: `.github/workflows/deploy-frontend.yml`, `infra/README.md`, `README.md`, `docs/project_overview.md`

- [ ] **Step 1:** Workflow: thêm `push` lên `main`, `paths: ["frontend/**", ".github/workflows/deploy-frontend.yml"]`; giữ `workflow_dispatch`; thêm `concurrency` (group `deploy-frontend`, không hủy giữa chừng). Đồng bộ:
  1. `aws s3 sync dist/assets s3://$BUCKET/assets --cache-control "public,max-age=31536000,immutable" --delete`
  2. `aws s3 sync dist s3://$BUCKET --exclude "assets/*" --cache-control "no-cache" --delete`
  3. invalidation `/*` như cũ.
  Cập nhật comment đầu file: `VITE_API_BASE_URL` để trống khi đi qua CloudFront.
- [ ] **Step 2:** `infra/README.md`: mục CloudFront (URL web lấy từ `terraform output cdn`, biến repo `FRONTEND_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`, `/api/*` cùng domain nên không cần CORS). `README.md`: bỏ ghi chú deploy-frontend "chỉ chạy thủ công". `docs/project_overview.md`: ghi `/api/*` đi qua CloudFront tới API Gateway.
- [ ] **Step 3:** Kiểm tra YAML: `npx --yes yaml-lint` không có thì đọc lại bằng mắt; `terraform fmt -check` vẫn đạt.
- [ ] **Step 4:** Commit `ci(frontend): tự deploy frontend khi merge, cache dài cho assets`.

### Task 5: Apply, đặt biến repo, kiểm tra thật (cần người dùng đồng ý từng bước)

- [ ] **Step 1:** Hỏi người dùng → apply planfile (sinh lại plan nếu code đổi sau Task 2) → plan lại "No changes" → xóa planfile.
- [ ] **Step 2:** Hỏi người dùng → `gh variable set FRONTEND_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID` (environment `aws` hoặc repo, theo chỗ các biến cũ đang đặt); `VITE_API_BASE_URL` để trống.
- [ ] **Step 3:** Hỏi người dùng → chạy `deploy-frontend` bằng `workflow_dispatch` trên nhánh tính năng không được (Environment `aws` chỉ nhận `main`) nên deploy lần đầu xảy ra khi merge; trước merge kiểm tra bằng cách `aws s3 sync` bản build local lên bucket (cần đồng ý).
- [ ] **Step 4:** Kiểm tra: `curl -I https://<domain>/` 200, `curl -I https://<domain>/jobs/123` 200 text/html, `curl https://<domain>/api/users/health` trả JSON (503/502 nếu service đang 0 — hỏi người dùng có tạm bật service không), mở `/status` trong trình duyệt.
- [ ] **Step 5:** Push nhánh, tạo PR theo template (che ID), cập nhật Notion việc 14 "Chờ duyệt PR"; sau merge xem workflow deploy-frontend chạy xanh.
