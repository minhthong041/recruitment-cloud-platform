# Đồ án: Nền Tảng Tuyển Dụng Dựa Trên Đám Mây (JobStream)

## 1. Thông Tin Chung

* **Môn học:** Điện toán đám mây (Cloud Computing)
* **Nhóm:** 3 thành viên — thời gian thực hiện 8 tuần (xem `KeHoach_DoAn_CloudComputing.docx`)
* **Mục tiêu dự án:** Xây dựng một nền tảng kết nối người tìm việc và nhà tuyển dụng áp dụng kiến trúc Vi dịch vụ (Microservices), triển khai hoàn toàn trên hạ tầng đám mây AWS. Hệ thống đặc biệt chú trọng vào tính tách rời giữa các thành phần (Decoupling) và tối ưu hóa tài nguyên thông qua kiến trúc Đa công nghệ (Polyglot Architecture).
* **Công nghệ cốt lõi:**
  * **Frontend:** ReactJS (Vite)
  * **Backend:** Python (Django REST Framework, FastAPI, AWS Lambda)
  * **Database:** PostgreSQL (Amazon RDS), Amazon DynamoDB
  * **Cloud Provider:** Amazon Web Services (AWS)
  * **IaC & CI/CD:** Terraform, GitHub Actions

## 2. Các Chức Năng Chính (Core Features)

* **Dành cho Ứng viên (Candidates):** Đăng ký/Đăng nhập (Cognito), Tạo và quản lý hồ sơ, Tìm kiếm việc làm (Full-text Search), Upload CV và nộp hồ sơ ứng tuyển, Theo dõi trạng thái hồ sơ, Nhận gợi ý việc làm cá nhân hóa.
* **Dành cho Nhà tuyển dụng (Employers):** Quản lý thông tin công ty, Đăng tin tuyển dụng, Quản lý hồ sơ ứng viên (Approve/Reject).
* **Dành cho Quản trị viên (Admin):** Khóa và mở tài khoản, Gỡ tin vi phạm, Xem thống kê (đang làm ở R2). Quản trị viên không xem được hồ sơ chi tiết và CV của ứng viên.
* **Hệ thống (System):** Thông báo In-app (polling) và Email, Ghi nhận hành vi người dùng (view/click/apply) phục vụ gợi ý việc làm.

## 3. Kiến Trúc Microservices & Phân Bổ Công Nghệ

Hệ thống tuân thủ nguyên tắc **Database-per-service** và **Polyglot Programming** (sử dụng framework phù hợp nhất cho từng đặc thù nghiệp vụ), bao gồm 5 services độc lập:

1. **User Service (Nghiệp vụ cốt lõi):** Quản lý định danh, hồ sơ ứng viên và nhà tuyển dụng. Bản ghi trong `user_db` do chính User Service tạo ở lần gọi `GET /api/users/me` đầu tiên, từ claims của ID token; không service hay Lambda nào khác ghi vào `user_db`.
   * *Công nghệ:* **Django REST Framework + PostgreSQL (`user_db`)**
2. **Job Service (Nghiệp vụ cốt lõi):** Quản lý vòng đời của tin tuyển dụng và các danh mục kỹ năng, vị trí; tìm kiếm bằng Full-text Search của PostgreSQL (tsvector + GIN index).
   * *Công nghệ:* **Django REST Framework + PostgreSQL (`job_db`)**
3. **Application Service (I/O Bound):** Xử lý luồng nộp hồ sơ: ghi nhận nhanh rồi phát sự kiện sang SQS để xử lý bất đồng bộ.
   * *Công nghệ:* **FastAPI + PostgreSQL (`application_db`)**
4. **Recommendation Service (Data Processing):** Ghi nhận sự kiện hành vi người dùng và trả về gợi ý việc làm theo hướng content-based (độ trùng kỹ năng giữa ứng viên và job, cộng trọng số hành vi).
   * *Công nghệ:* **FastAPI + Amazon DynamoDB**
5. **Notification Service (Event-Driven):** Được kích hoạt bởi sự kiện từ SQS để lưu thông báo In-app và gửi Email.
   * *Công nghệ:* **AWS Lambda (Python) + Amazon DynamoDB + Amazon SES**
   * *Lý do dùng DynamoDB:* Lambda không cần đặt trong VPC và không bị cạn kết nối như khi dùng RDS.

## 4. Kiến Trúc Đám Mây AWS (AWS Cloud Architecture)

Hệ thống được thiết kế theo các Tầng (Tiers) chuẩn của kiến trúc Cloud Native. Sơ đồ: [docs/architecture](architecture/README.md).

### A. Tầng Client & Edge (Giao tiếp & Định tuyến)
* **Amazon S3 & CloudFront:** Lưu trữ mã nguồn Frontend tĩnh và phân phối nội dung qua CDN. Request `/api/*` cũng đi qua CloudFront (không cache) tới API Gateway, nên web và API cùng domain, không cần CORS. Tên miền riêng (tùy chọn) dùng Route 53 và chứng chỉ ACM ở `us-east-1`, gắn làm alias của distribution. CloudFront cũng phân phối ảnh avatar/logo từ bucket ảnh qua đường `/media/*` của cùng distribution (CloudFront Function bỏ tiền tố `/media` trước khi đọc S3).
* **Amazon API Gateway (HTTP API):** Cửa ngõ duy nhất (Single Entry Point) cho mọi request. Định tuyến theo URL tới các service trên Fargate (qua VPC Link + Application Load Balancer) hoặc tới Lambda.
* **Amazon Cognito:** Quản lý Authentication và cấp JWT Token, với 3 nhóm người dùng `candidate` / `employer` / `admin`. Nhóm `admin` không tự đăng ký được, chỉ gán bằng AWS CLI (xem `infra/README.md`). API Gateway dùng Cognito JWT Authorizer để chặn request không hợp lệ ngay tại cửa ngõ. Frontend gửi **ID token** (có claim `email`). Ba Lambda trigger của User Pool (code ở `services/cognito-triggers`): **Pre Sign-up** từ chối đăng ký khi `custom:role` không phải `candidate`/`employer`; **Post-Confirmation** gán nhóm theo `custom:role`; **Pre Token Generation** chép nhóm sang claim `groups` (không dấu hai chấm) để API Gateway ghi vào header `x-user-groups`.

### B. Tầng Compute (Xử Lý Logic)
* **Amazon ECR (Elastic Container Registry):** Lưu trữ Docker Images của 4 microservices (User, Job, Application, Recommendation).
* **Amazon ECS với AWS Fargate:** Chạy các container Django và FastAPI mà không cần quản lý máy chủ, có ECS Service Auto Scaling: Job và Application Service tự chạy từ 1 đến 3 task để giữ CPU trung bình quanh 60%.
* **ECS Service Connect (Cloud Map):** Cho các service gọi nhau nội bộ bằng tên cố định `http://<tên>-service:8000` (namespace HTTP `recruitment`, không cần Route 53), không đi qua ALB hay API Gateway; ví dụ Application Service kiểm tra tin tuyển dụng ở Job Service. Địa chỉ nằm trong biến `JOB_SERVICE_URL`, `USER_SERVICE_URL` của task definition.
* **AWS Lambda:** Thực thi Notification Service và 3 Cognito trigger (Pre Sign-up, Post-Confirmation, Pre Token Generation; không ghi database nên không cần vào VPC), chỉ tính tiền theo thời gian chạy thực tế.

### C. Tầng Lưu Trữ (Storage & Databases)
* **Amazon RDS (PostgreSQL):** Chứa các database có cấu trúc (`user_db`, `job_db`, `application_db`). Chạy Single-AZ khi phát triển để tiết kiệm chi phí; có thể bật Multi-AZ khi demo tính sẵn sàng cao (High Availability).
* **Amazon DynamoDB:** NoSQL serverless cho dữ liệu hành vi (Recommendation) và thông báo (Notification).
* **Amazon S3 (File Storage):** Hai bucket tách biệt: bucket **CV** private, chỉ đọc qua Pre-signed URL ngắn hạn; bucket **ảnh** (avatar, logo) chỉ cho CloudFront đọc qua Origin Access Control. Client upload trực tiếp bằng **Pre-signed POST**, giảm tải cho backend. Hai bucket nhận upload bật CORS chỉ cho các domain của web (tên miền riêng, `www`, `*.cloudfront.net`) và `http://localhost:5173` khi phát triển.

### D. Tầng Giao Tiếp Bất Đồng Bộ (Integration & Decoupling)
* **Amazon SQS (Simple Queue Service):** Khi ứng viên nộp hồ sơ hoặc nhà tuyển dụng đổi trạng thái hồ sơ, Application Service gửi sự kiện vào SQS; sự kiện này tự động kích hoạt Lambda (Notification Service). Message xử lý lỗi 3 lần được chuyển sang **Dead-Letter Queue** để xem lại; Lambda báo lỗi theo từng message (`ReportBatchItemFailures`) nên một message hỏng không làm cả lô phải xử lý lại.
* **Amazon SES (Simple Email Service):** Gửi email thông báo tự động (lưu ý chế độ sandbox chỉ gửi tới email đã xác minh).

### E. Tầng Mạng & Bảo Mật (Networking & Security)
* **Amazon VPC:** 2 Availability Zone, subnet public/private, Security Group theo nguyên tắc quyền tối thiểu.
* **Truyền danh tính người dùng:** API Gateway ghi đè claims đã xác thực vào header ở route cần đăng nhập và xóa các header này ở route công khai; ALB là internal nên không ai gọi thẳng vào service được. Tên header (chốt ở PR #7):
  * `x-user-sub` ← claim `sub`: xác định người gọi.
  * `x-user-groups` ← claim `groups`: phân quyền `candidate` / `employer` / `admin`, dạng `candidate` hoặc `candidate,employer` (service tách theo dấu phẩy). API Gateway không nhận claim có dấu hai chấm (`cognito:groups`) trong parameter mapping, nên Pre Token Generation trigger chép nhóm sang claim `groups`; không có nhóm thì giá trị là `none` (service trả 403).
  * `x-user-email` ← claim `email`: chỉ để log; email lưu vào dữ liệu luôn lấy từ User Service.
  * Service đọc danh tính từ các header này, không tự giải mã JWT. Riêng Notification Service (Lambda được API Gateway gọi trực tiếp) đọc `requestContext.authorizer.jwt.claims`.
* **Route công khai và route cần đăng nhập:** mặc định mọi route cần đăng nhập và frontend gửi ID token. Access token vẫn qua được JWT Authorizer (thiếu `aud` thì API Gateway kiểm `client_id`) nhưng không có claim `groups`, nên API yêu cầu vai trò trả 403, kể cả khi client tự gửi header `x-user-groups`. Route công khai là các API có `security: []` trong `docs/openapi`, liệt kê ở `infra/terraform/modules/api/routes.json`; CI kiểm hai nơi khớp nhau.
* **API nội bộ:** `/api/users/internal/*`, `/api/jobs/internal/*` và `/api/applications/internal/*` bắt buộc header `X-Internal-Token`; từ Internet đi vào bị ALB trả 404, chỉ gọi được qua Service Connect. Token do Terraform sinh, lưu ở secret `recruitment/app/internal-api-token`; ECS điền vào biến `INTERNAL_API_TOKEN` của User, Job, Application và Recommendation Service. Job Service có `/api/jobs/internal/open-with-skills` (việc 33) cho Recommendation Service gọi. Application Service có `/api/applications/internal/employers/{employer_id}/candidates/{candidate_id}` (việc 72) cho User Service gọi: nhà tuyển dụng chỉ xem được hồ sơ ứng viên đã nộp vào tin của mình. User Service gọi Application Service rồi Job Service tuần tự, mỗi bên timeout 3 giây nên tệ nhất khoảng 6 giây; chấp nhận ở quy mô hiện tại. Ứng viên chỉ xem được hồ sơ của chính mình; employer bị giới hạn như trên; admin nhận 403 (việc 68). Nếu `INTERNAL_API_TOKEN` của User Service trống hoặc lệch với Application Service thì employer nhận 503 (an toàn, có log cảnh báo). Mức bảo vệ này phụ thuộc việc đồng bộ vai trò Cognito ↔ `role_id` trong `/me`.
* **AWS Secrets Manager / SSM Parameter Store:** Lưu thông tin bí mật (mật khẩu DB, token nội bộ), không commit vào mã nguồn.
* **IAM:** Mỗi service có Task Role / Execution Role riêng với quyền tối thiểu.

### F. Tầng Giám Sát & Vận Hành (Observability & Operations)
* **Amazon CloudWatch:** Gom log tập trung từ Fargate, Lambda và API Gateway (giữ 7 ngày); một Dashboard chung và các Alarm (lỗi 5xx, độ trễ p95, DLQ có message, CPU ECS) gửi email qua **Amazon SNS**.
* **AWS Budgets:** Cảnh báo khi chi phí vượt ngưỡng.
* **IaC + GitHub Actions:** Dựng/gỡ toàn bộ hạ tầng bằng một lệnh; tự động build image → push ECR → deploy ECS, và cập nhật code Lambda thông báo, khi merge vào `main`.

## 5. Điểm Sáng Kỹ Thuật (Technical Highlights)

1. **Polyglot Microservices:** Django cho các service nặng về dữ liệu quan hệ, FastAPI cho các service I/O bất đồng bộ, AWS Lambda cho các tác vụ hướng sự kiện (Event-driven).
2. **Event-Driven Decoupling:** Nộp hồ sơ phản hồi ngay mà không chờ gửi email; luồng thông báo xử lý qua SQS → Lambda, có DLQ và Alarm khi lỗi.
3. **Serverless NoSQL cho dữ liệu hành vi:** Tách luồng ghi lịch sử tương tác sang DynamoDB thay vì dùng chung PostgreSQL, tránh nghẽn cơ sở dữ liệu chính.
4. **Lazy Registration (UX-Driven):** Ứng viên có thể đăng ký nhanh và xem việc làm ngay; hồ sơ chi tiết chỉ bắt buộc khi nộp đơn, được kiểm tra chéo qua giao tiếp giữa các microservices.
5. **Auto Scaling có số liệu chứng minh:** Load test bằng k6 vào API tìm kiếm, ghi nhận số task Fargate tăng/giảm và độ trễ p95 (xem [load-test.md](load-test.md)).
6. **Infrastructure as Code & CI/CD:** Hạ tầng tái tạo được, deploy tự động, kiểm soát chi phí bằng Budget alarm.
