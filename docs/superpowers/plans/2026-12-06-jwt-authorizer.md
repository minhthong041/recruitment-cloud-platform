# Việc 17 – JWT Authorizer và header x-user-* – Kế hoạch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API Gateway chặn request không có ID token Cognito ở mọi route trừ route công khai theo OpenAPI, ghi/xóa header `x-user-*`, và `/api/users/internal/*` trả 404 từ Internet.

**Architecture:** Module `api` thêm JWT Authorizer và tách integration tới ALB thành hai (ghi claims / xóa header). Route mặc định `ANY /api/<tên>[/{proxy+}]` gắn Authorizer; route công khai và route riêng tư cần khai báo cụ thể đọc từ `modules/api/routes.json`. Test Python so `routes.json` với OpenAPI và mô phỏng cách API Gateway chọn route. ALB thêm rule 404 cho `/api/users/internal/*`.

**Tech Stack:** Terraform (AWS provider ~> 6.0), API Gateway HTTP API, Python 3.12 `unittest` + PyYAML, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-06-jwt-authorizer-design.md`

## Global Constraints

- Nhánh `infra/jwt-authorizer` cắt từ `main`.
- Chỉ `terraform plan`; `apply`, tạm bật service ECS, tạo user Cognito thử: chỉ khi người dùng đồng ý trong chat.
- Không in/commit `terraform.tfvars`, account ID, ID thật của resource (che trong PR và output gửi người dùng).
- PowerShell: nạp lại PATH Machine+User và `$env:AWS_PROFILE='recruitment'` trước lệnh terraform/aws.
- Plan an toàn: `plan -out` vào scratchpad → `apply` planfile → `plan` lại phải "No changes" → xóa planfile.
- Commit Conventional Commits tiếng Việt, scope `infra`; không thêm dòng ghi công Claude.
- Tên header cố định: `x-user-sub`, `x-user-email`, `x-user-groups`.
- Audience của Authorizer = `module.auth.app_client_id`; issuer = `module.auth.issuer_url`; nguồn token `$request.header.Authorization`.
- Không thêm CORS cho API.

## Review Focus

- Claim có dấu hai chấm `cognito:groups` trong `request_parameters` có thể bị API Gateway từ chối khi apply — nếu lỗi, ghi ruling và đổi cách lấy (ví dụ bỏ `x-user-groups` khỏi mapping, ghi rõ trong tài liệu); kiểm tra khi apply.
- User chưa thuộc group nào (trước khi việc 16 lên) → claim `cognito:groups` không có: request không được trả 500 — kiểm tra bằng token thật nếu người dùng cho tạo user thử; nếu không kiểm được, ghi vào PR là rủi ro còn mở.
- Gửi access token thay vì ID token → 401 (access token không có `aud`): ghi rõ trong `docs/project_overview.md` để frontend (việc 29) gửi ID token.
- Đổi integration `alb` sang tên mới không được làm route mất target giữa chừng — dùng `moved`, plan không có destroy integration.
- `x-user-sub` tự gửi tới route công khai không được tới service — kiểm bằng curl sau apply (service log hoặc endpoint trả header) nếu có cách; tối thiểu kiểm `request_parameters` trong plan.

---

### Task 1: Danh sách route và test hợp đồng/mô phỏng

**Files:**
- Create: `infra/terraform/modules/api/routes.json`
- Create: `infra/terraform/modules/api/test_routes.py`
- Modify: `.github/workflows/ci.yml` (job `terraform`: cài PyYAML, chạy test)

**Interfaces:**
- Produces: `routes.json` dạng `{"public": [route_key...], "protected": [route_key...]}`, route key dạng `"GET /api/jobs/{id}"` / `"ANY /api/jobs/mine"`. Task 2 đọc bằng `jsondecode(file("${path.module}/routes.json"))`.
- Test coi các route mặc định là `ANY /api/<p>` và `ANY /api/<p>/{proxy+}` (có Authorizer) với `<p>` ∈ `users, jobs, applications, recommendations` — khớp `module.compute.api_paths`.

- [ ] **Step 1: Viết test** `test_routes.py` (`unittest`, đọc `docs/openapi/{user,job,application,recommendation}-service.yaml` theo đường dẫn tương đối từ file test):
  - `test_public_routes_match_openapi`: tập `"<METHOD> <path>"` của operation có `security: []` (security operation, nếu không có thì security gốc) == tập `public` trong `routes.json`.
  - `test_every_protected_operation_hits_authorized_route`: với mỗi operation cần đăng nhập, đổi biến đường dẫn thành giá trị mẫu (`{id}` → `1`, biến khác → `x`), chọn route theo hàm `select_route(method, path, routes)`; route được chọn không thuộc `public`.
  - `test_every_public_operation_hits_public_route`: tương tự, route được chọn thuộc `public`.
  - `test_select_route_prefers_literal_over_variable`: `select_route("GET", "/api/jobs/mine", ...)` trên tập `{"GET /api/jobs/{id}", "ANY /api/jobs/mine", "ANY /api/jobs/{proxy+}"}` → `"ANY /api/jobs/mine"`; và không có `ANY /api/jobs/mine` thì → `"GET /api/jobs/{id}"` (chứng minh vì sao cần route `protected`).
  - `test_protected_routes_are_not_public`: `public ∩ protected` rỗng.
- [ ] **Step 2:** `python -I -m unittest discover -s infra/terraform/modules/api -p "test_*.py"` → FAIL (chưa có `routes.json`).
- [ ] **Step 3:** Viết `select_route(method, path, route_keys) -> str | None` trong file test. Quy tắc (theo tài liệu HTTP API): so từng đoạn, đoạn chữ cố định > `{biến}` > `{proxy+}` (chỉ ở cuối, khớp ≥ 1 đoạn); hòa thì method cụ thể > `ANY`. Viết `routes.json`: `public` lấy từ OpenAPI; `protected` = `["ANY /api/jobs/mine", "ANY /api/users/me/company-profile"]` (thêm route nào test còn báo thiếu).
- [ ] **Step 4:** Chạy lại → PASS cả 5 test.
- [ ] **Step 5:** CI job `terraform` (working-directory `infra`): thêm `actions/setup-python@v5` (3.12), `pip install "pyyaml>=6,<7"`, `python -m unittest discover -s terraform/modules/api -p "test_*.py"`.
- [ ] **Step 6:** Commit `feat(infra): danh sách route công khai theo OpenAPI và test chọn route`.

### Task 2: Authorizer, hai integration, route và rule ALB

**Files:**
- Modify: `infra/terraform/modules/api/{main,variables}.tf`, `infra/terraform/main.tf` (truyền `jwt_issuer`, `jwt_audience`), `infra/terraform/modules/compute/alb.tf`

**Interfaces:**
- Consumes: `routes.json` (Task 1); `module.auth.issuer_url`, `module.auth.app_client_id`.
- Produces: biến module api `jwt_issuer` (string), `jwt_audience` (string); resource `aws_apigatewayv2_authorizer.cognito`, `aws_apigatewayv2_integration.alb_auth`, `aws_apigatewayv2_integration.alb_public` (`moved` từ `alb`); `aws_lb_listener_rule.block_internal` priority 5.

- [ ] **Step 1:** Authorizer `JWT`, `identity_sources = ["$request.header.Authorization"]`, `jwt_configuration { issuer, audience = [aud] }`.
- [ ] **Step 2:** `moved { from = aws_apigatewayv2_integration.alb  to = aws_apigatewayv2_integration.alb_public }`; `alb_public` thêm `request_parameters` `remove:header.x-user-sub|x-user-email|x-user-groups = "''"`; `alb_auth` giống cấu hình cũ, `request_parameters` `overwrite:header.x-user-sub = "$context.authorizer.claims.sub"`, `x-user-email = "$context.authorizer.claims.email"`, `x-user-groups = "$context.authorizer.claims.cognito:groups"`.
- [ ] **Step 3:** Route: mặc định (`local.route_keys` cũ) + `protected` → `alb_auth`, `authorization_type = "JWT"`, `authorizer_id`; `public` → `alb_public`, `NONE`. Giữ địa chỉ resource `aws_apigatewayv2_route.service[<key>]` cho route mặc định để không bị tạo lại; route mới dùng resource riêng hoặc cùng map (người làm chọn, miễn plan không destroy route cũ).
- [ ] **Step 4:** ALB rule `block_internal`: priority 5, `path_pattern ["/api/users/internal", "/api/users/internal/*"]`, `fixed-response` 404 JSON `{"detail":"Not Found"}`.
- [ ] **Step 5:** `terraform fmt -recursive`, `validate` → Success; `plan -out <scratchpad>/tf17.plan` → có add authorizer, `alb_auth`, route public/protected, listener rule; update in-place route mặc định và `alb_public`; **0 destroy**. Lưu tóm tắt (che ID).
- [ ] **Step 6:** Commit `feat(infra): JWT Authorizer Cognito, ghi/xóa header x-user-* và chặn /api/users/internal`.

### Task 3: Tài liệu

**Files:**
- Modify: `docs/project_overview.md`, `infra/README.md`, `CONTRIBUTING.md` (nếu có mục API)

- [ ] **Step 1:** `docs/project_overview.md`: mục xác thực — frontend gửi **ID token** `Authorization: Bearer <id_token>`; API Gateway ghi `x-user-sub`, `x-user-email`, `x-user-groups` (định dạng ghi sau khi quan sát ở Task 4), xóa ở route công khai; service không tự kiểm JWT; `/api/users/internal/*` chỉ gọi nội bộ.
- [ ] **Step 2:** `infra/README.md` mục API Gateway: thêm API công khai = sửa OpenAPI (`security: []`) **và** `modules/api/routes.json`, CI kiểm khớp; đường dẫn chữ cố định trùng chỗ biến của route công khai thì thêm vào `protected`.
- [ ] **Step 3:** Commit `docs(infra): cách xác thực qua API Gateway và thêm route công khai`.

### Task 4: Apply và kiểm tra thật (cần người dùng đồng ý từng bước)

- [ ] **Step 1:** Hỏi → apply planfile → plan lại "No changes" → xóa planfile.
- [ ] **Step 2:** Không cần service chạy: `curl <cf>/api/users/me` → 401; `curl -H "x-user-sub: x" <cf>/api/jobs/mine` → 401; `curl <cf>/api/users/internal/1` → 401 (route mặc định chặn trước ALB) — 404 kiểm ở Step 3.
- [ ] **Step 3:** Hỏi → tạm bật service: `/api/<tên>/health` 200 không token; `GET /api/jobs` không còn 401 (404/200 tùy service chưa có API); bật xong tắt lại.
- [ ] **Step 4:** Hỏi → tạo user Cognito thử (`admin-create-user` + mật khẩu do người dùng đặt) để kiểm token thật và định dạng `x-user-groups`; nếu người dùng không muốn, ghi là kiểm ở việc 29. Cập nhật định dạng vào `docs/project_overview.md`.
- [ ] **Step 5:** Push, tạo PR (template, che ID), cập nhật Notion việc 17 "Chờ duyệt PR".
