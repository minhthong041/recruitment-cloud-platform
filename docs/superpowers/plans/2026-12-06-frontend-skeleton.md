# Khung frontend (việc 15) — Kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dựng khung frontend (routing 2 vai trò, layout, theme Mantine, component chung, client API, đăng nhập giả lập, wireframe) để A và B làm trang ở Đợt 2.

**Architecture:** SPA React 18 + Vite; `createBrowserRouter` với một `AppLayout` (Mantine `AppShell`) bọc mọi trang; `AuthProvider` cấp vai trò (giả lập ở dev, chừa chỗ cho Cognito); mọi lời gọi API qua `src/api/client.js` với `ApiError` thống nhất.

**Tech Stack:** React 18.3, Vite 6, Mantine 8 (`@mantine/core|hooks|form|notifications`), `react-router` 7, `@tabler/icons-react`, Vitest 5 + Testing Library + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-06-frontend-skeleton-design.md`

## Global Constraints

- Nhánh `feature/frontend-skeleton` từ `main`; commit theo Conventional Commits, scope `frontend` (ví dụ `feat(frontend): ...`); không thêm dòng attribution Claude.
- Giữ React `^18.3.1`, Vite `^6`, JavaScript (`.jsx`/`.js`), không TypeScript. Mantine `^8.3`, `react-router` `^7.18` (bản mới hơn đòi React 19).
- Trang ứng viên trong `src/pages/candidate`, nhà tuyển dụng trong `src/pages/employer`; gọi API chỉ qua `src/api/client.js`.
- Không viết mã màu trực tiếp trong trang; màu lấy từ theme (`primaryColor: "indigo"`, `defaultRadius: "md"`, font `Be Vietnam Pro`).
- Chữ hiển thị bằng tiếng Việt; tên biến, hàm bằng tiếng Anh.
- Biến môi trường mới phải có trong `frontend/.env.example`.
- Chạy trong `frontend/`: `npm test` và `npm run build` đạt sau mỗi task.

## Review Focus

1. Bản build (`npm run build`, không đặt `VITE_AUTH_MODE`) không được hiện nút đăng nhập giả lập — test ở Task 2 (`isMockMode` theo env).
2. Body lỗi không phải JSON (502 HTML từ API Gateway/ALB) không được làm vỡ client: `ApiError.message` là `"<status> <statusText>"` — test ở Task 1.
3. F5 ở `/candidate/profile` khi đã "đăng nhập" giả lập vẫn giữ phiên (đọc lại `sessionStorage`) — test ở Task 2.
4. Đăng nhập xong được đưa về trang định vào trước đó (`location.state.from`), không phải luôn về `/` — test ở Task 3.
5. Gọi API bị 401 thì phiên bị xóa và về `/login`, nhưng lỗi mạng (`status 0`) thì không — test ở Task 1 (callback chỉ gọi khi 401).

---

### Task 1: Công cụ test và client API

**Files:**
- Modify: `frontend/package.json` (dependencies, script `"test": "vitest run"`), `frontend/vite.config.js` (khối `test`), `.github/workflows/ci.yml` (thêm `- run: npm test` sau `npm ci` trong job `frontend`)
- Create: `frontend/src/test/setup.js`, `frontend/src/api/client.test.js`
- Modify: `frontend/src/api/client.js`

**Interfaces:**
- Produces:
  - `class ApiError extends Error { status: number; message: string; fieldErrors: Record<string, string[]> | null; body: any }`
  - `apiRequest(method: string, path: string, { query?: object, body?: any, signal?: AbortSignal } = {}): Promise<any>` — trả JSON, `null` khi 204.
  - `apiGet(path, opts)`, `apiPost(path, body, opts)`, `apiPut(path, body, opts)`, `apiPatch(path, body, opts)`, `apiDelete(path, opts)`.
  - `setTokenProvider(fn: () => Promise<string|null> | string | null): void`
  - `setUnauthorizedHandler(fn: () => void): void`

- [ ] **Step 1: Cài dependency** (trong `frontend/`)

`npm i @mantine/core@^8.3 @mantine/hooks@^8.3 @mantine/form@^8.3 @mantine/notifications@^8.3 react-router@^7.18 @tabler/icons-react`
`npm i -D vitest@^5 jsdom @testing-library/react@^16 @testing-library/dom@^10 @testing-library/user-event @testing-library/jest-dom postcss postcss-preset-mantine postcss-simple-vars`

`vite.config.js`: thêm `test: { environment: "jsdom", setupFiles: "./src/test/setup.js", globals: true }`. `setup.js`: import `@testing-library/jest-dom/vitest`; polyfill `window.matchMedia` và `ResizeObserver` (Mantine cần trong jsdom); `afterEach` xóa `sessionStorage` và reset `setTokenProvider(null)`, `setUnauthorizedHandler(null)`.

- [ ] **Step 2: Viết test thất bại** `client.test.js` (mock `global.fetch` bằng `vi.fn`):
  - `attaches bearer token from provider`: `setTokenProvider(async () => "abc")`; `apiGet("/api/x")` → header `Authorization` = `"Bearer abc"`.
  - `omits authorization without token`: không có header `Authorization`.
  - `builds query string`: `apiGet("/api/jobs", { query: { q: "dev", page: 2, empty: undefined } })` → URL `"/api/jobs?q=dev&page=2"`.
  - `sends json body`: `apiPost("/api/x", { a: 1 })` → method `POST`, `Content-Type: application/json`, body `'{"a":1}'`.
  - `returns null on 204`.
  - `parses detail error`: 404 `{ detail: "Không tìm thấy." }` → `ApiError` với `status 404`, `message "Không tìm thấy."`, `fieldErrors null`.
  - `parses field errors`: 400 `{ title: ["Bắt buộc."], non_field_errors: ["Sai."] }` → `message "Sai."`, `fieldErrors` = đúng object đó.
  - `falls back on non-json error`: 502 body `"<html>"`, statusText `"Bad Gateway"` → `message "502 Bad Gateway"`.
  - `network error`: fetch reject → `ApiError` `status 0`, `message "Không kết nối được máy chủ."`.
  - `calls unauthorized handler only on 401`: handler `vi.fn()`; 401 → gọi 1 lần và vẫn throw `ApiError`; lỗi mạng → không gọi.

- [ ] **Step 3: Chạy** `npm test` — Expected: FAIL (các hàm chưa tồn tại).

- [ ] **Step 4: Viết `client.js`** theo Interfaces. `BASE_URL` giữ từ `VITE_API_BASE_URL`. `message` cho lỗi trường: `non_field_errors[0]` nếu có, ngược lại lỗi đầu tiên của trường đầu tiên; nếu body là object nhưng không có `detail` lẫn danh sách thì dùng `"<status> <statusText>"`. Giữ `apiGet(path)` dùng được không cần đối số thứ hai.

- [ ] **Step 5: Chạy** `npm test` và `npm run build` — Expected: PASS, build thành công.

- [ ] **Step 6: Commit** `feat(frontend): client API thống nhất lỗi, gắn JWT và công cụ test`

---

### Task 2: Đăng nhập giả lập và phân quyền theo vai trò

**Files:**
- Create: `frontend/src/auth/AuthProvider.jsx`, `frontend/src/auth/RequireRole.jsx`, `frontend/src/auth/mode.js`, `frontend/src/auth/auth.test.jsx`
- Modify: `frontend/.env.example` (thêm `VITE_AUTH_MODE=` kèm chú thích: `mock` để bật vào thử theo vai trò; để trống thì dev là mock, bản build là cognito)

**Interfaces:**
- Consumes: `setTokenProvider`, `setUnauthorizedHandler` (Task 1).
- Produces:
  - `isMockMode(env = import.meta.env): boolean` — `true` khi `env.VITE_AUTH_MODE === "mock"`, hoặc `env.DEV && !env.VITE_AUTH_MODE`.
  - `ROLES = { CANDIDATE: "candidate", EMPLOYER: "employer" }`, `ROLE_LABELS = { candidate: "Ứng viên", employer: "Nhà tuyển dụng" }`.
  - `<AuthProvider>`; `useAuth(): { user, role, isAuthenticated, isMock, loginAs(role), logout() }`. `user` dạng claims: `{ sub, email, name, "cognito:groups": [role] }`; `role` = phần tử đầu của `cognito:groups` hoặc `null`.
  - Khóa `sessionStorage`: `"rcp.mockUser"`.
  - `<RequireRole role="candidate|employer">` bọc `<Outlet/>`: chưa đăng nhập → `<Navigate to="/login" state={{ from: location }} replace/>`; sai vai trò → hiện `ForbiddenPage` (Task 3 cung cấp; ở task này render `<Text>Bạn không có quyền xem trang này.</Text>` trong `RequireRole`, Task 3 thay bằng component).

- [ ] **Step 1: Viết test thất bại** `auth.test.jsx` (render với `MemoryRouter` + `MantineProvider` + `AuthProvider`):
  - `isMockMode`: `{DEV:true}` → true; `{DEV:false}` → false; `{DEV:false, VITE_AUTH_MODE:"mock"}` → true; `{DEV:true, VITE_AUTH_MODE:"cognito"}` → false.
  - `loginAs persists and restores`: `loginAs("candidate")` → `role === "candidate"`, `sessionStorage["rcp.mockUser"]` có; unmount rồi render lại → vẫn `isAuthenticated`.
  - `logout clears session`.
  - `RequireRole redirects guest to login`: route `/candidate/profile` bọc `RequireRole role="candidate"` → thấy nội dung route `/login`.
  - `RequireRole blocks wrong role`: đăng nhập `employer`, vào `/candidate/profile` → thấy `"Bạn không có quyền xem trang này."`.
  - `RequireRole allows matching role`: đăng nhập `candidate` → thấy nội dung trang.
  - `unauthorized handler logs out`: sau khi `AuthProvider` mount, gọi handler đã đăng ký → `isAuthenticated === false`.

- [ ] **Step 2: Chạy** `npm test` — Expected: FAIL.
- [ ] **Step 3: Viết `mode.js`, `AuthProvider.jsx`, `RequireRole.jsx`** theo Interfaces. `AuthProvider` đăng ký `setTokenProvider(() => null)` ở chế độ giả lập (chưa có token thật; ghi chú TODO Đợt 2: thay bằng ID token Cognito) và `setUnauthorizedHandler(logout)`. Ở chế độ `cognito`, `loginAs` không làm gì.
- [ ] **Step 4: Chạy** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(frontend): đăng nhập giả lập theo vai trò và RequireRole`

---

### Task 3: Theme, layout, component chung và routing

**Files:**
- Create: `frontend/src/theme.js`, `frontend/postcss.config.cjs`, `frontend/src/router.jsx`, `frontend/src/layouts/AppLayout.jsx`, `frontend/src/components/{PageHeader,PlaceholderPage,LoadingState,ErrorState,EmptyState,StatusBadge,JobCard}.jsx`, `frontend/src/pages/{HomePage,JobDetailPage,CompanyPage,LoginPage,RegisterPage,NotificationsPage,StatusPage,NotFoundPage,ForbiddenPage}.jsx`, `frontend/src/pages/candidate/{ProfilePage,ApplicationsPage,RecommendationsPage}.jsx`, `frontend/src/pages/employer/{CompanyProfilePage,JobsPage,JobFormPage,ApplicationsPage,ApplicationDetailPage}.jsx`, `frontend/src/router.test.jsx`
- Modify: `frontend/src/main.jsx`, `frontend/index.html` (font Be Vietnam Pro 400/500/600/700, `lang="vi"`, title), `frontend/src/auth/RequireRole.jsx` (dùng `ForbiddenPage`)
- Delete: `frontend/src/App.jsx` (nội dung chuyển sang `StatusPage`)

**Interfaces:**
- Consumes: `useAuth`, `RequireRole`, `ROLE_LABELS`, `isMockMode` (Task 2); `apiGet`, `ApiError` (Task 1).
- Produces:
  - `theme` (`createTheme`): `primaryColor: "indigo"`, `defaultRadius: "md"`, `fontFamily` và `headings.fontFamily` = `"Be Vietnam Pro, system-ui, sans-serif"`.
  - `routes` (mảng route object, export từ `router.jsx`) và `router = createBrowserRouter(routes)` — test dùng `createMemoryRouter(routes, { initialEntries })`.
  - `<PageHeader title description? actions?/>`; `<PlaceholderPage title description owner/>` (owner: `"A – Thủy" | "B – Lưu" | "C – Thông"`, hiện badge "Đang xây dựng"); `<LoadingState/>`; `<ErrorState error onRetry?/>` (hiện `error.message`); `<EmptyState title description? action?/>`; `<StatusBadge status/>`; `<JobCard job/>` (tên trường theo schema tin trong `GET /api/jobs` của `docs/openapi/job-service.yaml`; hiện tiêu đề, công ty, địa điểm, lương, hình thức làm việc; link tới `/jobs/:id`).
  - `StatusBadge` map (giá trị đúng như enum trong `docs/openapi`): hồ sơ `Pending` "Chờ xem" (yellow), `Reviewed` "Đã xem" (blue), `Interviewing` "Phỏng vấn" (violet), `Approved` "Đã duyệt" (green), `Rejected` "Từ chối" (red); tin `Draft` "Nháp" (gray), `Open` "Đang tuyển" (indigo), `Closed` "Đã đóng" (dark). Giá trị khác hiện nguyên chữ, màu gray.

Routes, tiêu đề trang và người phụ trách đúng như bảng Route trong spec; `/status` là `StatusPage` (nội dung cũ của `App.jsx`, không có trong menu). Menu theo vai trò: ứng viên "Hồ sơ của tôi", "Việc đã nộp", "Gợi ý cho tôi"; nhà tuyển dụng "Công ty", "Tin tuyển dụng", "Hồ sơ nhận được". `LoginPage`: khi `isMock` hiện 2 nút "Vào thử: Ứng viên" / "Vào thử: Nhà tuyển dụng", gọi `loginAs` rồi `navigate(location.state?.from?.pathname ?? defaultPath(role))` với `defaultPath`: candidate → `/candidate/profile`, employer → `/employer/jobs`; khi không mock hiện `Alert` "Chưa kết nối Cognito (Đợt 2)". `main.jsx`: `MantineProvider theme={theme}` + `Notifications` + `AuthProvider` + `RouterProvider`; import `@mantine/core/styles.css`, `@mantine/notifications/styles.css`. `postcss.config.cjs` theo hướng dẫn Mantine + Vite (breakpoints `mantine-breakpoint-*`).

- [ ] **Step 1: Viết test thất bại** `router.test.jsx` (helper `renderAt(path, role?)` dùng `createMemoryRouter(routes)` trong các provider; `role` thì ghi `sessionStorage["rcp.mockUser"]` trước khi render):
  - `home is public`: `/` → heading "Việc làm".
  - `every route renders its title`: lặp bảng (path, role, title) cho đủ 14 route trong spec → `findByRole("heading", { name: title })`.
  - `guest is sent to login and back`: `/employer/jobs` không role → thấy nút "Vào thử: Nhà tuyển dụng"; bấm → heading của trang Tin tuyển dụng.
  - `wrong role sees forbidden`: role `candidate` vào `/employer/jobs` → "Bạn không có quyền xem trang này."
  - `menu follows role`: role `employer` → có link "Hồ sơ nhận được", không có "Gợi ý cho tôi".
  - `unknown path shows 404`: `/khong-ton-tai` → "Không tìm thấy trang".
  - `StatusBadge` `Approved` → "Đã duyệt"; `Open` → "Đang tuyển"; `"WEIRD"` → "WEIRD".

- [ ] **Step 2: Chạy** `npm test` — Expected: FAIL.
- [ ] **Step 3: Viết theme, layout, component, các trang, router và `main.jsx`** theo Interfaces. Layout: `AppShell` header cao 60; màn hình `< sm` dùng `Burger` mở `Drawer` chứa menu. Chuông: `ActionIcon` + `Indicator` hiện 0 (TODO Đợt 2 nối `/api/notifications/unread-count`), link tới `/notifications`.
- [ ] **Step 4: Chạy** `npm test` và `npm run build` — Expected: PASS, build thành công.
- [ ] **Step 5: Kiểm tra bằng mắt**: `npm run dev`, mở `http://localhost:5173`, vào thử 2 vai trò, mở từng mục menu và thu hẹp cửa sổ để kiểm tra Burger.
- [ ] **Step 6: Commit** `feat(frontend): theme Mantine, layout, component chung và routing 2 vai trò`

---

### Task 4: Wireframe và tài liệu

**Files:**
- Create: `docs/frontend/wireframes.md`
- Modify: `README.md` (phần frontend), `docs/superpowers/specs/2026-12-06-frontend-skeleton-design.md` (không đổi nội dung; chỉ commit cùng)

- [ ] **Step 1: Viết `wireframes.md`**: bảng route (copy từ spec), khung chữ cho layout chung (desktop và mobile), danh sách việc, chi tiết tin, hồ sơ ứng viên, đăng/sửa tin, hồ sơ nhận được + chi tiết, thông báo. Mỗi khung dùng đúng tên component ở Task 3 và tên trường lấy từ `docs/openapi`.
- [ ] **Step 2: Cập nhật `README.md`**: lệnh `npm run dev` / `npm test` / `npm run build`; chế độ đăng nhập giả lập (`VITE_AUTH_MODE`); trang mới đặt ở đâu, dùng `PageHeader` và các trạng thái chung; link tới `docs/frontend/wireframes.md`.
- [ ] **Step 3: Chạy** `npm test` và `npm run build` trong `frontend/` — Expected: PASS.
- [ ] **Step 4: Commit** `docs(frontend): wireframe các màn hình chính và hướng dẫn khung frontend` (gồm cả spec và plan trong `docs/superpowers/`).
