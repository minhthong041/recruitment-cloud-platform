# Thiết kế: Khung frontend (việc 15, Đợt 1)

## Mục đích

Dựng khung frontend để A (Thủy, user/job) và B (Lưu, application/recommendation/notification) làm trang cho service của mình ở Đợt 2 mà không phải tự dựng routing, layout, cách gọi API hay kiểu giao diện. Tiêu chí của nhóm cho khung này là các trang phải trông đồng nhất và thẩm mỹ, dù 3 người cùng viết.

**Hoàn thành khi** (theo Notion):
- mở được các trang trống của ứng viên và nhà tuyển dụng qua routing;
- có layout và component chung;
- `api/client.js` xử lý lỗi thống nhất và có chỗ gắn JWT;
- có wireframe các màn hình chính;
- `npm run build` đạt;
- A và B đã xem.

## Mục tiêu và giới hạn

| | Nội dung |
|---|---|
| **Làm** | Router với đủ route của 2 vai trò; layout chung (header, menu theo vai trò, chuông thông báo); theme Mantine; component chung dùng nhiều lần; client API thống nhất; context đăng nhập dạng "giả lập" để xem trang theo vai trò; wireframe; một test tối thiểu. |
| **Không làm** | Luồng đăng nhập Cognito thật (Amplify/SRP), gọi API nghiệp vụ thật, nội dung các trang. Các phần này thuộc Đợt 2. |
| **Tránh** | Mỗi trang một kiểu (CSS riêng, màu tự chọn), vì vậy mọi trang chỉ dùng component Mantine và theme chung. Tránh để chế độ giả lập đăng nhập lọt vào bản build chạy trên AWS. |

## Ràng buộc

- Giữ React 18 + Vite 6 và JavaScript (không chuyển TypeScript); giữ proxy `/api/*` trong `vite.config.js`.
- Quy ước của repo: gọi API qua `src/api/client.js`; trang ứng viên ở `src/pages/candidate`, nhà tuyển dụng ở `src/pages/employer`.
- Định dạng lỗi của mọi service (theo `docs/openapi`): `{ "detail": "..." }`, hoặc lỗi validate dạng `{ "<trường>": ["..."], "non_field_errors": [...] }`.
- Frontend gửi **ID token** của Cognito trong header `Authorization: Bearer <token>`; vai trò lấy từ claim `cognito:groups` (`candidate` / `employer`).
- Biến môi trường chỉ qua `VITE_*` trong `.env.example`.

## Các cách đã cân nhắc

| Cách | Đánh đổi |
|---|---|
| **Mantine + theme riêng** (đã chọn) | Đẹp sẵn, đủ form/bảng/modal/thông báo; cả nhóm dùng cùng component nên đồng nhất. Thêm dependency, phải học API Mantine. |
| shadcn/ui (Tailwind + Radix) | Đẹp nhất, nhưng cài đặt và làm form phức tạp hơn, tài liệu thiên về TypeScript. |
| Tailwind hoặc CSS tự viết | Linh hoạt, nhưng không có người thiết kế nên dễ xấu và lệch nhau giữa các trang. |

Người dùng (C) chọn **Mantine** vì ưu tiên giao diện thẩm mỹ và đồng nhất với ít công sức nhất.

## Thiết kế

### Thư viện

- `@mantine/core`, `@mantine/hooks`, `@mantine/form`, `@mantine/notifications` **bản 8** (Mantine 9 đòi React 19, trái ràng buộc giữ React 18); cần `postcss-preset-mantine` theo hướng dẫn cài với Vite.
- `react-router` (v7, chế độ thư viện, `createBrowserRouter`; v8 đòi React 19).
- `@tabler/icons-react` cho icon (bộ icon Mantine dùng trong tài liệu).
- Test: `vitest` + `@testing-library/react` + `jsdom`; thêm script `npm test`.

### Theme

`src/theme.js`: màu chủ đạo một màu (đề xuất `indigo`), `defaultRadius: "md"`, font **Be Vietnam Pro** (Google Fonts, nạp trong `index.html`), nền trang xám rất nhạt, nội dung trong `Container size="lg"`. Mọi màu trong trang lấy từ theme, không viết mã màu trực tiếp.

### Route

| Đường dẫn | Trang | Ai xem | Người làm nội dung (Đợt 2) |
|---|---|---|---|
| `/` | Danh sách việc làm, tìm kiếm | Công khai | A |
| `/jobs/:id` | Chi tiết tin, nút nộp hồ sơ | Công khai | A (nộp hồ sơ: B) |
| `/companies/:id` | Hồ sơ công ty | Công khai | A |
| `/login`, `/register` | Đăng nhập, đăng ký (chọn vai trò) | Khách | C |
| `/notifications` | Thông báo | Đã đăng nhập | B |
| `/candidate/profile` | Hồ sơ ứng viên: thông tin, kỹ năng, kinh nghiệm, địa chỉ, CV | `candidate` | A |
| `/candidate/applications` | Hồ sơ đã nộp | `candidate` | B |
| `/candidate/recommendations` | Việc làm gợi ý | `candidate` | B |
| `/employer/company` | Hồ sơ công ty của tôi | `employer` | A |
| `/employer/jobs` | Tin của tôi | `employer` | A |
| `/employer/jobs/new`, `/employer/jobs/:id/edit` | Đăng / sửa tin | `employer` | A |
| `/employer/applications` | Hồ sơ nhận được | `employer` | B |
| `/employer/applications/:id` | Chi tiết hồ sơ: duyệt / từ chối, tải CV | `employer` | B |
| `*` | 404 | Mọi người | C |

Mỗi trang ở bước này chỉ có tiêu đề, mô tả ngắn, tên người phụ trách, và trạng thái "Đang xây dựng".

`RequireRole` bọc nhóm route `/candidate/*` và `/employer/*`: chưa đăng nhập thì chuyển về `/login`; sai vai trò thì hiện trang "Không có quyền".

### Layout

`AppLayout` (Mantine `AppShell`): header có logo, link "Việc làm", menu theo vai trò, chuông thông báo (badge số chưa đọc, tạm là 0), menu tài khoản (tên, vai trò, đăng xuất) hoặc nút Đăng nhập/Đăng ký. Màn hình hẹp: menu chuyển vào `Burger` + `Drawer`. Phần thân là `<Outlet />` trong `Container`.

### Component chung (`src/components`)

| Component | Dùng cho |
|---|---|
| `PageHeader` | Tiêu đề trang + mô tả + vùng nút hành động bên phải |
| `PlaceholderPage` | Trang trống "Đang xây dựng", ghi người phụ trách |
| `LoadingState`, `ErrorState`, `EmptyState` | Ba trạng thái khi tải dữ liệu; `ErrorState` nhận `ApiError` |
| `StatusBadge` | Trạng thái hồ sơ/tin với màu cố định (ví dụ chờ duyệt, đã duyệt, từ chối, nháp, đang tuyển, đã đóng) |
| `JobCard` | Thẻ tin tuyển dụng dùng ở danh sách, gợi ý; nhận dữ liệu mẫu |

Không làm thêm component khi chưa có trang cần.

### Client API (`src/api/client.js`)

- `apiRequest(method, path, { query, body, signal })` + các hàm tắt `apiGet`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`. Giữ chữ ký `apiGet(path)` hiện tại để trang health không hỏng.
- Lớp `ApiError` có `status`, `message` (lấy từ `detail`, hoặc lỗi đầu tiên), `fieldErrors` (đối tượng trường → danh sách lỗi) để gắn thẳng vào `form.setErrors` của `@mantine/form`. Lỗi mạng: `status = 0`, thông báo tiếng Việt.
- Chỗ gắn JWT: `setTokenProvider(async () => token | null)`; nếu có token thì thêm `Authorization: Bearer`. Đợt 2 chỉ cần gọi hàm này với hàm lấy ID token từ Cognito.
- Gặp 401: gọi `onUnauthorized` (do `AuthProvider` đăng ký) để xóa phiên và chuyển về `/login`.
- `204` trả `null`; body JSON tự đặt `Content-Type`.

### Đăng nhập tạm (`src/auth`)

- `AuthProvider` + `useAuth()` trả `{ user, role, isAuthenticated, isMock, loginAs(role), logout }` (`loginAs` chỉ có tác dụng ở chế độ giả lập). `user` có dạng giống claims của ID token (`sub`, `email`, `cognito:groups`) để Đợt 2 thay nguồn dữ liệu mà không sửa trang.
- Chế độ giả lập: trang `/login` có 2 nút "Vào thử với vai trò Ứng viên / Nhà tuyển dụng", lưu vào `sessionStorage`. Chỉ bật khi `import.meta.env.DEV` hoặc `VITE_AUTH_MODE=mock`; mặc định trong bản build là `cognito`, khi đó trang đăng nhập hiện thông báo "Chưa kết nối Cognito (Đợt 2)". Thêm `VITE_AUTH_MODE` vào `.env.example`.

### Trang health hiện tại

Chuyển nội dung `App.jsx` thành trang `/status` (không có trong menu), giữ để kiểm tra kết nối khi deploy (việc 14).

### Wireframe

`docs/frontend/wireframes.md`: khung chữ cho layout chung và các màn hình chính (danh sách việc, chi tiết tin, hồ sơ ứng viên, đăng tin, hồ sơ nhận được, thông báo), kèm bảng route ở trên. Đủ để A và B thống nhất bố cục; chi tiết từng trường làm ở Đợt 2.

### Tài liệu và test

- Cập nhật `README.md` phần frontend (lệnh chạy, chế độ giả lập, nơi đặt trang).
- Test: `client.js` (gắn token, parse lỗi `detail` và lỗi trường, 401, 204) và `RequireRole` (chuyển hướng khi chưa đăng nhập, sai vai trò).
- Thêm bước `npm test` vào job `frontend` của CI (hiện job chỉ chạy `npm ci` và `npm run build`).
- Kiểm tra: `npm run build` và `npm test` đạt; mở thử từng route bằng 2 vai trò giả lập.

## Để người làm tự quyết

Tên file trong `pages/`, chữ trên trang trống, nội dung khung wireframe, cách chia nhỏ layout thành component con, màu cụ thể của từng trạng thái trong `StatusBadge`.

## Quyết định do Claude đề xuất (C có thể sửa)

React Router v7; `@tabler/icons-react`; màu `indigo`, font Be Vietnam Pro; chế độ đăng nhập giả lập chỉ ở dev; wireframe dạng chữ trong `docs/frontend/`; trang health chuyển sang `/status`; phân công nội dung trang theo service sở hữu.
