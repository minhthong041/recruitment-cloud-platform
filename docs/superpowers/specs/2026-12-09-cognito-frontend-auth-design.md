# Việc 29 – Đăng ký, đăng nhập Cognito thật trên frontend

## Mục đích

Người dùng thật đăng ký và đăng nhập trên web CloudFront, mọi request gửi kèm ID token để API Gateway (JWT Authorizer,
việc 17) cho qua và ghi header `x-user-*`. Đây là điều kiện của buổi demo (việc 31): đi hết luồng đăng tin → nộp hồ sơ
→ duyệt bằng tài khoản thật.

**Hoàn thành khi** (Notion): RegisterPage chọn vai trò (`custom:role`), xác nhận email; LoginPage đăng nhập Cognito;
tokenProvider trả ID token và tự làm mới; hết phiên chuyển về đăng nhập; biến `VITE_COGNITO_*` đặt trong environment
`aws`; đăng ký 1 ứng viên và 1 nhà tuyển dụng thật trên URL CloudFront rồi gọi `/api/users/me` được; có test.

Kiểm tra trên AWS cũng đóng nốt:

- **Việc 16:** service nhận đúng `x-user-groups` từ token thật; header `x-user-*` giả do client gửi bị API Gateway ghi đè.
- **Việc 28:** upload avatar/logo trên web và ảnh hiển thị qua `/media/*`.

## Không làm

- Quên mật khẩu, đổi mật khẩu, đổi email (Cognito hỗ trợ khôi phục bằng email; thêm sau nếu cần).
- Hosted UI / OAuth, đăng nhập Google.
- Sửa Terraform Cognito: User Pool, app client (SRP, không secret), Lambda trigger đã đủ.

## Cách làm đã chốt

**Thư viện:** `aws-amplify` v6, chỉ dùng `aws-amplify/auth` (người dùng chọn; so sánh ở dưới).

**Phạm vi** (người dùng chốt):

- Đăng ký: chọn vai trò ứng viên / nhà tuyển dụng, email, mật khẩu → nhập mã xác nhận gửi qua email, có nút gửi lại mã.
  Xác nhận xong tự đăng nhập.
- Đăng nhập email + mật khẩu. Tài khoản chưa xác nhận email → chuyển sang bước nhập mã.
- Đăng xuất. Token tự làm mới; làm mới thất bại → về `/login` với thông báo hết phiên (cơ chế `sessionExpired` có sẵn).
- Phiên lưu ở localStorage (mặc định của Amplify): đóng trình duyệt vẫn còn đăng nhập tới khi refresh token hết hạn
  (30 ngày).
- Chế độ giả lập (`npm run dev`, nút "Vào thử") giữ nguyên để chạy local với docker compose.

## Thiết kế

### `src/auth/cognito.js` (mới)

Lớp mỏng bọc Amplify để các trang và test không phụ thuộc trực tiếp vào Amplify.

- `configureCognito(env)`: gọi `Amplify.configure` với `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` (một lần).
  Thiếu biến thì trả `false` để trang đăng nhập báo "chưa cấu hình Cognito" thay vì lỗi khó hiểu.
- `register({ email, password, role })`: `signUp` với `userAttributes: { email, "custom:role": role }`, `autoSignIn: true`.
- `confirmRegistration(email, code)`, `resendCode(email)`, `login(email, password)`, `logout()`.
- `currentClaims()`: `fetchAuthSession()` → payload ID token (hoặc `null`).
- `getIdToken()`: `fetchAuthSession()` → chuỗi ID token; Amplify tự làm mới khi sắp hết hạn.
- `cognitoErrorMessage(error)`: đổi lỗi Cognito sang tiếng Việt (`UsernameExistsException`,
  `InvalidPasswordException`, `CodeMismatchException`, `ExpiredCodeException`, `LimitExceededException`,
  `NotAuthorizedException`, `UserNotConfirmedException`, lỗi mạng).

### `AuthProvider`

- Chế độ Cognito: lúc mở app đọc phiên sẵn có (`currentClaims`); thêm cờ `initializing` để `RequireRole` không đẩy về
  `/login` trước khi đọc xong (F5 ở trang cần đăng nhập).
- `user` = payload ID token (đúng dạng đang dùng: `sub`, `email`, `cognito:groups`), nên các trang khác không đổi.
- `tokenProvider` = `getIdToken` khi có phiên, `null` khi là khách (trang công khai không gửi token).
- Đăng nhập xong gọi `GET /api/users/me` (không chặn nếu lỗi) để User Service tạo bản ghi `users` ngay; các API khác của
  User Service trả 404 nếu chưa có bản ghi này.
- Đăng nhập được nhưng token không có group (Post-Confirmation lỗi): báo lỗi và đăng xuất, không vào app với vai trò rỗng.
- `logout` gọi `signOut` của Amplify ở chế độ Cognito.

### Trang

- `LoginPage`: chế độ giả lập giữ các nút "Vào thử"; chế độ Cognito là form email + mật khẩu, link sang đăng ký.
- `RegisterPage`: hai bước trong cùng trang (form đăng ký → nhập mã). Mở từ LoginPage khi tài khoản chưa xác nhận thì
  vào thẳng bước nhập mã (email truyền qua `location.state`). Ở chế độ giả lập báo "dùng Vào thử ở trang đăng nhập".
- Mật khẩu kiểm tra trước ở client theo chính sách User Pool: ≥ 8 ký tự, có chữ thường, chữ hoa, số.

### Cấu hình và deploy

- `deploy-frontend.yml` đã đọc `vars.VITE_COGNITO_USER_POOL_ID`, `vars.VITE_COGNITO_CLIENT_ID`; cần đặt hai biến này
  trong environment `aws` (giá trị từ `terraform output auth`). **Hỏi người dùng trước khi đặt.**
- `frontend/.env.example` đã có các biến; bổ sung hướng dẫn chạy local ở chế độ Cognito nếu cần.

### Test

`vi.mock("aws-amplify/auth")`, kiểm tra: đăng ký gửi đúng `custom:role`; bước nhập mã và gửi lại mã; đăng nhập chuyển
theo vai trò; tài khoản chưa xác nhận chuyển sang bước nhập mã; thông báo lỗi tiếng Việt; F5 khôi phục phiên (không bị
đẩy về `/login`); request gửi `Authorization: Bearer <ID token>` và không gửi header `x-user-*`; làm mới token lỗi →
hết phiên; token không có group → báo lỗi.

### Kiểm tra trên AWS (sau khi merge và deploy)

1. Đăng ký 1 ứng viên, 1 nhà tuyển dụng trên URL CloudFront (email thật, mã xác nhận). Giới hạn 50 email/ngày của Cognito.
2. Đăng nhập, mở hồ sơ → `GET /api/users/me` trả đúng `role`.
3. Việc 16: dùng ID token gọi `GET /api/users/me` kèm header giả `x-user-groups: employer` bằng tài khoản ứng viên →
   vẫn ra `candidate`; không có token → 401.
4. Việc 28: upload avatar (ứng viên) và logo (nhà tuyển dụng), ảnh hiện qua `/media/*`.
5. Xong đưa `service_desired_count` về 0.

## Các cách đã cân nhắc

| Cách | Ưu | Nhược |
|---|---|---|
| **`aws-amplify` v6 Auth (chọn)** | API async rõ ràng, tự làm mới token, `autoSignIn` sau xác nhận, AWS bảo trì, chạy với Vite không cần cấu hình | Bundle tăng vài chục KB (gzip) |
| `amazon-cognito-identity-js` | Nhỏ hơn | API callback, tự viết làm mới token, cần polyfill `global` cho Vite, AWS đã chuyển trọng tâm sang Amplify |
| Hosted UI (OAuth) | Không cần thư viện SRP | Sửa Terraform (domain, callback URL), giao diện khác web, khó gửi `custom:role` lúc đăng ký |

Tự viết SRP bằng Web Crypto: loại vì dễ sai về mật mã.

## Để người làm tự quyết

Bố cục form, chữ trên nút, cách chia component con, cách mock Amplify trong test.
