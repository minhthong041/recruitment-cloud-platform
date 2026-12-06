# Việc 17 – JWT Authorizer, route công khai, header x-user-*, chặn /api/users/internal

## Mục đích

Cả nhóm sắp đưa lên AWS code đọc người dùng từ header `x-user-*` (việc 18–25). Hiện mọi route trên API Gateway
đều `authorization_type = NONE`, nên ai cũng gửi được `x-user-sub` tùy ý và service sẽ tin. Việc này đặt kiểm tra
đăng nhập ở API Gateway để service không phải tự kiểm tra JWT (quy tắc 5 của AGENTS.md).

**Hoàn thành khi:**

- Route cần đăng nhập không có ID token Cognito hợp lệ → 401 từ API Gateway.
- Route cần đăng nhập: API Gateway ghi đè `x-user-sub`, `x-user-groups`, `x-user-email` từ claims.
- Route công khai (theo OpenAPI, `security: []`): đi qua không cần token, các header `x-user-*` bị xóa.
- `/api/users/internal/*` từ Internet → 404.
- `/health` của 4 service vẫn 200 không cần token (trang `/status`).

## Không làm trong việc này

- CORS cho API: không cần, frontend gọi `/api/*` qua cùng domain CloudFront (việc 14).
- Chặn gọi thẳng `execute-api` bỏ qua CloudFront (`disable_execute_api_endpoint` hoặc header bí mật): để sau.
- Route cho notification (Lambda): chưa có trên API Gateway, làm ở Đợt 3 theo cùng quy tắc.
- Code đọc header trong service: việc 18–24.

## Cách làm đã chốt: mặc định bắt đăng nhập (cách A)

- `ANY /api/<tên>` và `ANY /api/<tên>/{proxy+}` gắn JWT Authorizer.
- Route công khai khai báo thêm, cụ thể theo method và đường dẫn trong OpenAPI, không Authorizer.
- Endpoint mới quên khai báo sẽ bị khóa (401) chứ không bị lộ.

Cách đã loại:

- **B. Mặc định công khai, liệt kê route cần đăng nhập:** quên khai báo là lộ API.
- **Service tự kiểm tra JWT:** trái quy tắc của dự án.

## Thiết kế

### Authorizer

`aws_apigatewayv2_authorizer` kiểu `JWT`, nguồn `$request.header.Authorization`, issuer = `module.auth.issuer_url`,
audience = `module.auth.app_client_id` (ID token có `aud` = client id). Module `api` nhận thêm 2 biến này.

### Hai integration tới ALB

Cùng VPC Link và listener ALB, khác `request_parameters`:

| Integration | Dùng cho | `request_parameters` |
|---|---|---|
| `alb_auth` | route có Authorizer | `overwrite:header.x-user-sub = $context.authorizer.claims.sub`, `overwrite:header.x-user-email = $context.authorizer.claims.email`, `overwrite:header.x-user-groups = $context.authorizer.claims.cognito:groups` |
| `alb_public` | route công khai | `remove:header.x-user-sub`, `remove:header.x-user-email`, `remove:header.x-user-groups` |

Integration `alb` cũ được thay bằng hai integration này (đổi tên trong state bằng `moved` cho `alb_public` nếu
được, tránh route mất target giữa chừng).

`x-user-groups` có dạng chuỗi do API Gateway sinh từ mảng claim (ví dụ `[candidate]`); ghi rõ định dạng thật
quan sát được sau apply vào `docs/project_overview.md` để A và B parse đúng.

### Danh sách route công khai

File `infra/terraform/modules/api/routes.json` gồm `public` (route công khai) và `protected` (route riêng tư cần
khai báo cụ thể), mỗi phần là mảng route key, ví dụ `"GET /api/jobs/{id}"`. Terraform đọc
bằng `jsondecode(file(...))`. Lấy đúng các operation `security: []` trong `docs/openapi/*.yaml` của 4 service đang
có route (user, job, application, recommendation).

### Route cụ thể hơn phải có Authorizer

API Gateway chọn route khớp cụ thể nhất, nên route công khai có biến đường dẫn sẽ "nuốt" đường dẫn riêng tư:

- `GET /api/jobs/{id}` khớp `/api/jobs/mine` → cần route `ANY /api/jobs/mine` có Authorizer.
- `GET /api/users/{id}/company-profile` khớp `/api/users/me/company-profile` (biến `{proxy+}` luôn được xét sau
  biến đơn) → cần route `ANY /api/users/me/company-profile` có Authorizer.

Danh sách route riêng tư bổ sung nằm cùng file JSON (`protected`), test mô phỏng bên dưới tìm ra đủ các trường hợp.

### Chặn `/api/users/internal/*`

Listener rule trên ALB, priority 5, path `/api/users/internal/*`, `fixed-response` 404 JSON giống default action.
Gọi nội bộ qua Service Connect (việc 26) không đi qua ALB nên không bị ảnh hưởng.

### Kiểm tra tự động

- **Test hợp đồng (node:test, chạy trong job `terraform` của CI):** đọc OpenAPI 4 service, lấy operation
  `security: []`, so khớp với phần `public` của `routes.json`. Thêm hoặc bỏ API công khai trong OpenAPI mà quên Terraform là CI đỏ.
- **Test che phủ:** với mỗi đường dẫn riêng tư trong OpenAPI (thay `{x}` bằng giá trị mẫu, ví dụ `mine`, `me`), mô
  phỏng cách API Gateway chọn route trên tập route (công khai + riêng tư + `ANY` mặc định) và khẳng định route
  được chọn có Authorizer. Bắt được lỗi `/api/jobs/mine` rơi vào `GET /api/jobs/{id}`.

### Kiểm tra sau apply (cần người dùng đồng ý apply, tạm bật service)

- `curl /api/jobs/health` → 200; `curl /api/jobs` → 200 không token.
- `curl /api/users/me` không token → 401; `curl -H "x-user-sub: x" /api/jobs/mine` → 401.
- `/api/users/internal/1` → 404.
- Có token thật: chỉ kiểm được sau việc 29 (Cognito ở frontend) hoặc tạo user thử bằng `aws cognito-idp` (hỏi người
  dùng trước). Kiểm `x-user-*` tới service: xem log của service hoặc một endpoint echo tạm thời (không merge).

## Để người làm tự quyết

Tên resource, cách viết mô phỏng chọn route trong test, cách tổ chức file JSON (một hay hai file).
