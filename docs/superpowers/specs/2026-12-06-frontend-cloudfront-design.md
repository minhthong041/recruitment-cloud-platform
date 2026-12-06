# Việc 14 – Deploy frontend lên S3 và CloudFront

## Mục đích

Cả nhóm (và giảng viên) mở web bằng một URL thật thay vì chạy `npm run dev`. Trang `/status` trên URL đó gọi được
`GET /api/<tên>/health` của 4 service. Mỗi lần merge thay đổi frontend vào `main` thì web tự cập nhật.

**Hoàn thành khi** (Notion): trang React mở được qua URL CloudFront, `/status` gọi được `/health` của 4 service qua
API Gateway, workflow `deploy-frontend` tự chạy khi merge.

## Không làm trong việc này

- CloudFront cho bucket ảnh (avatar, logo): lùi sang Đợt 2 (người dùng chốt).
- Domain riêng, chứng chỉ ACM, WAF.
- JWT Authorizer: việc 17.

## Cách làm đã chốt

**Frontend gọi API qua chính CloudFront (cách A).** Một distribution, hai đường:

| Đường dẫn | Origin | Cache | Ghi chú |
|---|---|---|---|
| mặc định (`/*`) | bucket `frontend`, đọc qua OAC | `Managed-CachingOptimized` | CloudFront Function đổi đường dẫn không có phần mở rộng (`/jobs/123`) thành `/index.html` |
| `/api/*` | API Gateway (`*.execute-api...`), HTTPS | `Managed-CachingDisabled` | `Managed-AllViewerExceptHostHeader` để chuyển nguyên `Authorization`, query; cho phép mọi method |

- Cùng domain nên không cần CORS; `VITE_API_BASE_URL` để trống, giống chạy local với Vite proxy.
  Phần CORS của việc 17 không còn cần nữa.
- Không dùng `custom_error_response` 403/404 → `index.html`: nó áp cho cả distribution, sẽ biến lỗi 404 JSON
  của API thành HTML.

### Các cách đã cân nhắc

- **A. `/api/*` qua CloudFront** (đã chọn): không CORS, không preflight, cấu hình frontend giống local.
  Đổi lại request API qua thêm một chặng CloudFront (trong gói miễn phí).
- **B. Frontend gọi thẳng URL API Gateway**: phải bật CORS ngay (kéo việc 17 lên), request có token kèm preflight.

## Thiết kế

- **Module mới `infra/terraform/modules/cdn`** (gọi từ root `main.tf`): distribution, OAC, CloudFront Function SPA,
  bucket policy của bucket `frontend` chỉ cho distribution này đọc (`AWS:SourceArn`). Đầu vào: tên/ARN/regional
  domain của bucket `frontend`, domain của API Gateway (từ `module.api.api_endpoint`). Đầu ra: domain, ID, ARN
  của distribution. Cách đặt module riêng thay vì nhét vào `storage` là quyết định của người làm: `storage` không
  phải phụ thuộc `api`.
- Module `storage` cần thêm output `bucket_regional_domain_names` (nếu chưa có).
- `price_class = PriceClass_200` (có edge châu Á, gần người dùng Việt Nam), HTTP → HTTPS, chứng chỉ mặc định
  `*.cloudfront.net`, `default_root_object = index.html`, IPv6 bật.
- **Role deploy (module `cicd`)**: thêm `s3:ListBucket` trên bucket `frontend`, `s3:PutObject`/`s3:DeleteObject`
  trên `bucket/*`, `cloudfront:CreateInvalidation` trên ARN distribution. Không cấp gì thêm.
- **Workflow `deploy-frontend.yml`**: bật `push` lên `main` với `paths: frontend/**` và chính file workflow; giữ
  `workflow_dispatch`. Đồng bộ hai lượt: `assets/` cache dài (`immutable`), `index.html` và phần còn lại
  `no-cache`; sau đó invalidation `/*`.
- **Biến repo GitHub** cần điền sau khi apply: `FRONTEND_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`; `VITE_API_BASE_URL`
  để trống. Mình hỏi người dùng trước khi đặt biến.
- **Tài liệu**: `infra/README.md` (URL web, các biến), README gốc (bỏ ghi chú "chỉ chạy thủ công" của
  deploy-frontend), `docs/project_overview.md` nếu cần ghi `/api/*` đi qua CloudFront.

## Kiểm tra

- `terraform validate`, `fmt`, `plan` (đính kèm tóm tắt vào PR, che ID thật).
- Sau khi người dùng đồng ý apply: mở URL CloudFront, F5 ở `/jobs/123` vẫn ra app, `/api/users/health` trả JSON.
  4 service đang `desired_count = 0`: muốn `/status` báo 200 phải tạm bật lên, sẽ hỏi người dùng trước (có phí ECS).
- Chạy workflow deploy-frontend (thủ công lần đầu hoặc qua merge) và xem log.

## Để người làm tự quyết

Tên resource, comment, cách viết CloudFront Function (JavaScript runtime 2.0), có thêm response headers policy
bảo mật hay không (`Managed-SecurityHeadersPolicy` nếu không gây lỗi).
