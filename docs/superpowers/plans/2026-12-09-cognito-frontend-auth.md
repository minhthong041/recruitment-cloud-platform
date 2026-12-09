# Đăng ký, đăng nhập Cognito thật trên frontend – Kế hoạch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng đăng ký (chọn vai trò, xác nhận email), đăng nhập, đăng xuất bằng Cognito trên web; mọi request gửi ID token tự làm mới.

**Architecture:** `src/auth/cognito.js` bọc `aws-amplify/auth`; `AuthProvider` dùng nó ở chế độ Cognito (khôi phục phiên, `tokenProvider`, hành động đăng nhập/đăng ký), chế độ giả lập giữ nguyên. `LoginPage` và `RegisterPage` chỉ gọi hành động của `useAuth()`.

**Tech Stack:** React 18, Mantine 8, react-router 7, `aws-amplify` ^6.22, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-09-cognito-frontend-auth-design.md`

## Global Constraints

- Chỉ sửa `frontend/` và tài liệu; không sửa Terraform, không sửa service.
- Chế độ giả lập (`isMockMode()` true) giữ nguyên hành vi và mọi test hiện có phải đạt.
- Chế độ Cognito không bao giờ gửi header `x-user-*`; gửi `Authorization: Bearer <ID token>` khi có phiên, không gửi gì khi là khách.
- Mật khẩu theo chính sách User Pool: ≥ 8 ký tự, có chữ thường, chữ hoa, số (không bắt buộc ký tự đặc biệt).
- `custom:role` chỉ nhận `candidate` hoặc `employer`.
- Thông báo cho người dùng bằng tiếng Việt; tên biến, hàm tiếng Anh.
- Thêm thư viện bằng khoảng phiên bản (`npm install aws-amplify@^6.22`), không sửa tay `package-lock.json`.
- Chạy test: `npx vitest run` trong `frontend/`; build: `npm run build`.

## Review Focus

1. F5 ở trang cần đăng nhập (chế độ Cognito, phiên còn hạn): không bị đẩy về `/login` trước khi đọc xong phiên → test ở Task 2.
2. Làm mới token thất bại giữa phiên: chỉ một lần báo hết phiên và về `/login`, không lặp → test ở Task 2.
3. Đăng nhập khi Amplify còn phiên cũ (`UserAlreadyAuthenticatedException`): coi như đã đăng nhập, không báo lỗi → test ở Task 1.
4. Đăng nhập tài khoản chưa xác nhận email: sang bước nhập mã với email điền sẵn, gửi lại mã được → test ở Task 3 và 4.
5. Khách xem trang công khai ở chế độ Cognito: không gửi `Authorization`, không gọi `fetchAuthSession` lỗi → test ở Task 2.

---

### Task 1: Lớp bọc Cognito `src/auth/cognito.js`

**Files:**
- Modify: `frontend/package.json` (thêm `aws-amplify`)
- Create: `frontend/src/auth/cognito.js`
- Test: `frontend/src/auth/cognito.test.js`

**Interfaces:**
- Produces (đều export từ `src/auth/cognito.js`):
  - `configureCognito(env = import.meta.env): boolean` – gọi `Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } })` một lần; thiếu một trong hai biến `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` → trả `false`, không gọi configure.
  - `register({ email, password, role }): Promise<void>` – `signUp({ username: email, password, options: { userAttributes: { email, "custom:role": role }, autoSignIn: true } })`.
  - `confirmRegistration(email, code): Promise<{ signedIn: boolean }>` – `confirmSignUp`; nếu `nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN"` thì gọi `autoSignIn()`, thành công → `{ signedIn: true }`, `autoSignIn` lỗi → `{ signedIn: false }` (trang chuyển sang đăng nhập).
  - `resendCode(email): Promise<void>` – `resendSignUpCode({ username: email })`.
  - `login(email, password): Promise<"signedIn" | "confirmSignUp">` – `signIn`; `nextStep.signInStep` `"DONE"` → `"signedIn"`, `"CONFIRM_SIGN_UP"` → `"confirmSignUp"`, bước khác → ném `Error`; lỗi tên `UserAlreadyAuthenticatedException` → `"signedIn"`.
  - `logout(): Promise<void>` – `signOut()`.
  - `currentClaims(): Promise<object | null>` – `fetchAuthSession()` → `tokens?.idToken?.payload ?? null`; lỗi → `null`.
  - `getIdToken(): Promise<string | null>` – `fetchAuthSession()` → `tokens?.idToken?.toString() ?? null`; lỗi thì ném tiếp.
  - `cognitoErrorMessage(error): string` – theo bảng dưới.

| `error.name` | Câu trả về |
|---|---|
| `UsernameExistsException` | `Email này đã được đăng ký.` |
| `InvalidPasswordException` | `Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.` |
| `CodeMismatchException` | `Mã xác nhận không đúng.` |
| `ExpiredCodeException` | `Mã xác nhận đã hết hạn, hãy gửi lại mã.` |
| `LimitExceededException`, `TooManyRequestsException` | `Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại.` |
| `NotAuthorizedException`, `UserNotFoundException` | `Email hoặc mật khẩu không đúng.` |
| `NetworkError` | `Không kết nối được tới máy chủ đăng nhập, vui lòng thử lại.` |
| khác | `Có lỗi xảy ra, vui lòng thử lại.` |

- [ ] **Step 1: Cài thư viện** – `npm install aws-amplify@^6.22` trong `frontend/`. Expected: `package.json` có `"aws-amplify": "^6.22.x"`.
- [ ] **Step 2: Viết test** `cognito.test.js` với `vi.mock("aws-amplify/auth")` và `vi.mock("aws-amplify")`:
  - `configureCognito({})` → `false`, `Amplify.configure` không được gọi; có đủ 2 biến → `true`, được gọi với `userPoolId`, `userPoolClientId` đúng.
  - `register(...)` gọi `signUp` với `userAttributes["custom:role"] === "employer"` và `autoSignIn: true`.
  - `confirmRegistration`: `COMPLETE_AUTO_SIGN_IN` + `autoSignIn` thành công → `{ signedIn: true }`; `autoSignIn` ném lỗi → `{ signedIn: false }`; `DONE` → `{ signedIn: false }`.
  - `login`: `DONE` → `"signedIn"`; `CONFIRM_SIGN_UP` → `"confirmSignUp"`; `signIn` ném `{ name: "UserAlreadyAuthenticatedException" }` → `"signedIn"`; `CONTINUE_SIGN_IN_WITH_TOTP_SETUP` → ném lỗi.
  - `currentClaims`: có token → payload; `fetchAuthSession` ném lỗi → `null`.
  - `getIdToken`: trả chuỗi từ `idToken.toString()`; không có `tokens` → `null`.
  - `cognitoErrorMessage` cho từng dòng bảng (dùng `it.each`).
- [ ] **Step 3: Chạy** `npx vitest run src/auth/cognito.test.js` – Expected: FAIL (module chưa có).
- [ ] **Step 4: Viết** `src/auth/cognito.js` theo Interfaces.
- [ ] **Step 5: Chạy lại** – Expected: PASS. Chạy cả bộ `npx vitest run` – Expected: toàn bộ PASS.
- [ ] **Step 6: Commit** `feat(frontend): lớp bọc Cognito bằng aws-amplify (việc 29)` (thêm `package.json`, `package-lock.json`, 2 file mới).

### Task 2: `AuthProvider` và `RequireRole` ở chế độ Cognito

**Files:**
- Modify: `frontend/src/auth/AuthProvider.jsx`, `frontend/src/auth/RequireRole.jsx`
- Test: `frontend/src/auth/auth.test.jsx` (thêm `describe("Cognito mode")`, `vi.mock("./cognito.js")`, `vi.stubEnv("VITE_AUTH_MODE", "cognito")`)

**Interfaces:**
- Consumes: Task 1 (`configureCognito`, `currentClaims`, `getIdToken`, `login`, `logout`, `register`, `confirmRegistration`, `resendCode`, `cognitoErrorMessage`).
- Produces – `useAuth()` có thêm:
  - `initializing: boolean` – `true` khi đang đọc phiên lúc mở app (chế độ giả lập luôn `false`).
  - `cognitoReady: boolean` – kết quả `configureCognito()` (giả lập: `false`).
  - `signIn(email, password): Promise<"signedIn" | "confirmSignUp">`
  - `signUp({ email, password, role }): Promise<void>`
  - `confirmSignUp(email, code): Promise<{ signedIn: boolean }>`
  - `resendCode(email): Promise<void>`
  - Lỗi từ các hàm trên ném `Error` có `message` đã dịch (`cognitoErrorMessage`), để trang hiện thẳng.
- Hành vi:
  - Mở app (Cognito): `initializing = true` → `currentClaims()` → có claims thì `setUser(claims)` → `initializing = false`.
  - Sau `signIn` `"signedIn"` hoặc `confirmSignUp` `{ signedIn: true }`: đọc `currentClaims()`; không có `cognito:groups` → `logout()` rồi ném `Error("Tài khoản chưa được gán vai trò, vui lòng thử lại sau hoặc liên hệ quản trị.")`; có → `setUser`, rồi gọi `apiGet("/api/users/me")` bỏ qua lỗi.
  - `tokenProvider` (Cognito): `userRef.current` null → `null`; có phiên → `getIdToken()`; trả `null` khi đang có phiên → ném `Error` (client.js coi là hết phiên).
  - `logout` (Cognito): gọi `cognito.logout()` (bỏ qua lỗi) và xóa `user`.
  - `RequireRole`: `initializing` → render `LoadingState`, không chuyển hướng.

- [ ] **Step 1: Viết test** (chế độ Cognito, mock `./cognito.js`):
  - `restores session on reload without redirecting`: `currentClaims` trả `{ sub, email, "cognito:groups": ["candidate"] }` chậm một nhịp (promise); render `/candidate/profile` → không thấy "Trang đăng nhập", sau đó thấy "Hồ sơ ứng viên".
  - `guest sends no Authorization`: `currentClaims` → `null`; `apiGet("/api/jobs")` → request không có header `Authorization`, `getIdToken` không được gọi.
  - `signed-in requests carry the ID token and no x-user headers`: `getIdToken` → `"id.jwt"`; header `Authorization: Bearer id.jwt`, không có `x-user-sub`.
  - `token refresh failure expires the session once`: `getIdToken` ném lỗi; gọi 2 request song song → `sessionExpired` true, `user` null, chỉ một lần chuyển (dùng lại mẫu test "flags session expired once for parallel 401s").
  - `signIn without group logs out with an error`: `login` → `"signedIn"`, `currentClaims` → `{ sub, email }` → `signIn` reject với message vai trò; `cognito.logout` được gọi; `isAuthenticated` false.
  - `signIn calls /api/users/me`: sau đăng nhập thành công có 1 request `GET /api/users/me`.
  - `signIn maps Cognito errors`: `login` ném `{ name: "NotAuthorizedException" }` → reject với `Email hoặc mật khẩu không đúng.`
- [ ] **Step 2: Chạy** `npx vitest run src/auth/auth.test.jsx` – Expected: các test mới FAIL, test cũ PASS.
- [ ] **Step 3: Sửa** `AuthProvider.jsx`, `RequireRole.jsx` theo Interfaces. Thay comment TODO Đợt 2.
- [ ] **Step 4: Chạy** `npx vitest run` – Expected: toàn bộ PASS.
- [ ] **Step 5: Commit** `feat(frontend): AuthProvider dùng phiên Cognito và gửi ID token (việc 29)`.

### Task 3: `LoginPage` chế độ Cognito

**Files:**
- Modify: `frontend/src/pages/LoginPage.jsx`
- Test: `frontend/src/pages/auth-pages.test.jsx` (mới; render theo `routes` thật như `jobs.test.jsx`, `vi.mock("../auth/cognito.js")`, `vi.stubEnv("VITE_AUTH_MODE", "cognito")`)

**Interfaces:**
- Consumes: Task 2 (`signIn`, `cognitoReady`, `isAuthenticated`, `role`).
- Hành vi: chế độ giả lập giữ nguyên. Chế độ Cognito: `cognitoReady` false → `Alert` "Chưa cấu hình Cognito (VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID)."; ngược lại form email + mật khẩu (`@mantine/form`, email bắt buộc đúng dạng, mật khẩu bắt buộc), nút "Đăng nhập" có `loading`, lỗi hiện trong `Alert` đỏ, link "Chưa có tài khoản? Đăng ký" tới `/register`. `signIn` → `"confirmSignUp"` thì `navigate("/register", { state: { confirmEmail: email, from } })`. Thành công thì để nhánh `isAuthenticated` có sẵn chuyển trang.

- [ ] **Step 1: Viết test**:
  - `cognito login goes to the role's page`: `login` → `"signedIn"`, `currentClaims` → employer → sau submit URL là `/employer/jobs`.
  - `wrong password shows the message`: `login` ném `NotAuthorizedException` → thấy `Email hoặc mật khẩu không đúng.`
  - `unconfirmed account goes to the code step`: `login` → `"confirmSignUp"` → URL `/register`, ô mã xác nhận hiện, email đã điền sẵn (text chứa email).
  - `missing config shows an alert`: `vi.stubEnv` hai biến Cognito rỗng → thấy "Chưa cấu hình Cognito".
  - Test chế độ giả lập hiện có (nút "Vào thử") vẫn đạt.
- [ ] **Step 2: Chạy** `npx vitest run src/pages/auth-pages.test.jsx` – Expected: FAIL.
- [ ] **Step 3: Sửa** `LoginPage.jsx`.
- [ ] **Step 4: Chạy** `npx vitest run` – Expected: PASS.
- [ ] **Step 5: Commit** `feat(frontend): trang đăng nhập Cognito (việc 29)`.

### Task 4: `RegisterPage` hai bước

**Files:**
- Modify: `frontend/src/pages/RegisterPage.jsx`
- Test: `frontend/src/pages/auth-pages.test.jsx`

**Interfaces:**
- Consumes: Task 2 (`signUp`, `confirmSignUp`, `resendCode`, `cognitoReady`, `isAuthenticated`, `role`, `isMock`).
- Hành vi:
  - Chế độ giả lập: `Alert` "Chế độ thử không cần đăng ký, dùng nút Vào thử ở trang đăng nhập." kèm link `/login`.
  - Bước 1: `SegmentedControl` vai trò (Ứng viên / Nhà tuyển dụng, mặc định Ứng viên), email, mật khẩu, nhập lại mật khẩu. Kiểm tra client: mật khẩu khớp chính sách Global Constraints (`/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/`), nhập lại phải trùng (`Mật khẩu nhập lại không khớp.`). Submit → `signUp` → sang bước 2.
  - Bước 2 (hoặc mở thẳng khi `location.state.confirmEmail`): hiện "Đã gửi mã xác nhận tới <email>", ô mã 6 chữ số, nút "Xác nhận", nút "Gửi lại mã" (thành công: thông báo `Đã gửi lại mã.`). `confirmSignUp` → `{ signedIn: true }` thì để nhánh `isAuthenticated` chuyển trang (giống LoginPage, dùng chung `targetAfterLogin` – export từ `LoginPage.jsx` hoặc chuyển vào `src/auth/redirect.js`); `{ signedIn: false }` → `navigate("/login")` kèm thông báo `Đã xác nhận email, vui lòng đăng nhập.`
  - Lỗi hiện trong `Alert` đỏ bằng `message` từ AuthProvider.

- [ ] **Step 1: Viết test**:
  - `register sends the chosen role then confirms and signs in`: chọn "Nhà tuyển dụng", nhập email/mật khẩu hợp lệ → `register` được gọi với `role: "employer"`; nhập mã `123456` → `confirmRegistration("x@example.com", "123456")`; `{ signedIn: true }` + claims employer → URL `/employer/jobs`.
  - `weak password is rejected before calling Cognito`: mật khẩu `abcdefgh` → thấy lỗi chính sách, `register` không được gọi.
  - `password mismatch`: → `Mật khẩu nhập lại không khớp.`
  - `existing email shows the message`: `register` ném `UsernameExistsException` → `Email này đã được đăng ký.`
  - `resend code`: bấm "Gửi lại mã" → `resendCode` với email; thấy `Đã gửi lại mã.`
  - `auto sign-in failure goes to login`: `{ signedIn: false }` → URL `/login`.
  - `mock mode shows the hint`: chế độ giả lập → thấy "Chế độ thử không cần đăng ký".
- [ ] **Step 2: Chạy** – Expected: FAIL.
- [ ] **Step 3: Sửa** `RegisterPage.jsx` (bỏ `PlaceholderPage`).
- [ ] **Step 4: Chạy** `npx vitest run` và `npm run build` – Expected: PASS, build thành công.
- [ ] **Step 5: Commit** `feat(frontend): trang đăng ký Cognito có xác nhận email (việc 29)`.

### Task 5: Tài liệu và cấu hình

**Files:**
- Modify: `frontend/.env.example` (ghi chú: chạy local ở chế độ Cognito cần `VITE_AUTH_MODE=cognito` và `VITE_API_BASE_URL` trỏ API thật, hoặc thử trên CloudFront), `docs/frontend/` hoặc `frontend/README.md` nếu có mục đăng nhập, `infra/README.md` mục deploy frontend (hai biến `VITE_COGNITO_*` lấy từ `terraform output auth`, đặt trong environment `aws`).

- [ ] **Step 1: Sửa tài liệu** theo danh sách trên.
- [ ] **Step 2: Kiểm tra** `npx vitest run`, `npm run build` – Expected: PASS.
- [ ] **Step 3: Commit** `docs(frontend): hướng dẫn cấu hình Cognito (việc 29)`.

### Task 6: Đưa lên AWS và kiểm tra (cần người dùng đồng ý từng bước)

Không phải code; mỗi bước có tác động ra ngoài nên hỏi trước.

- [ ] **Step 1:** Đặt `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` trong environment `aws` (`gh variable set ... --env aws`, giá trị từ `terraform output -json auth`).
- [ ] **Step 2:** Mở PR, chờ review, merge → `deploy-frontend.yml` tự chạy.
- [ ] **Step 3:** Bật service (`service_desired_count=1`) nếu đang tắt.
- [ ] **Step 4:** Người dùng đăng ký 1 ứng viên, 1 nhà tuyển dụng trên URL CloudFront (tự nhập mật khẩu và mã). Mở hồ sơ → `/api/users/me` trả đúng `role`.
- [ ] **Step 5 (việc 16):** Với ID token của ứng viên, `GET /api/users/me` kèm `x-user-groups: employer` và `x-user-sub` giả → vẫn ra đúng `sub`, `role: candidate`; không token → 401.
- [ ] **Step 6 (việc 28):** Upload avatar (ứng viên) và logo (nhà tuyển dụng); ảnh hiện qua `/media/*`.
- [ ] **Step 7:** Cập nhật Notion việc 29, 16, 28; đưa `service_desired_count` về 0.
