# Thiết kế lại giao diện tìm việc (Peacock) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đổi màu chính cả web sang Peacock (lương màu cam) và dựng lại trang danh sách việc làm (C + C1), chi tiết việc (D1), trang công ty (E).

**Architecture:** Màu khai báo một lần trong `src/theme.js` (bảng `peacock` làm `primaryColor`); các trang dựng lại bằng component Mantine. Thẻ việc làm `JobCard` dùng chung cho trang danh sách và trang công ty, hiển thị dạng lưới `SimpleGrid` 2 cột (1 cột trên điện thoại). Lọc vẫn qua query string như PR 32.

**Tech Stack:** React 19 + Vite, Mantine 8, `@tabler/icons-react`, React Router, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-09-frontend-peacock-redesign-design.md`

## Global Constraints

- Không viết mã màu trong component; lấy từ theme (`peacock.*`, `orange.*`, `gray.*`). Ngoại lệ duy nhất: gradient khối tìm kiếm/ảnh bìa dùng biến `var(--mantine-color-peacock-9)` → `var(--mantine-color-peacock-6)`.
- Bảng `peacock` (0→9): `#e7f6f9 #cdeaf0 #9fd5e1 #6dbfd1 #46acc3 #2d9fb9 #1a92ae #0e7c93 #056e84 #005f73`; `primaryShade: 7`.
- Lương: chữ `orange.9`, nhãn nền `orange.0`.
- Nền trang xám nhạt cho mọi trang: `AppShell` trong `layouts/AppLayout.jsx` đã có `bg="gray.0"` — giữ nguyên, không cần sửa. Menu khách hiện không có mục "Công ty" — không cần sửa `AppLayout`.
- Nút nộp hồ sơ giữ nhãn "Nộp hồ sơ" của `ApplyButton` (B) thay cho chữ "Ứng tuyển ngay" trong bản phác, để không đổi component và test của B.
- Không thêm API, không gọi API ngoài: `GET /api/jobs` (+ `/provinces`, `/skills`, `/work-models`, `/currencies`), `GET /api/jobs/:id`, `GET /api/users/:id/company-profile`, và các API `ApplyButton` đã gọi.
- Không hiện nút/lựa chọn không có tác dụng (không "Lưu tin", không lựa chọn sắp xếp bị khóa, không mục menu "Công ty").
- Chữ giao diện tiếng Việt; tên biến/hàm tiếng Anh. Commit Conventional Commits scope `frontend`, không thêm dòng ghi công Claude.
- Lệnh test: `cd frontend && npm test` (vitest run). Build: `cd frontend && npm run build`.

## Review Focus

1. Quay lại (Back) hoặc mở link có sẵn `?skills=...&province_code=...`: ô kỹ năng/tỉnh trong khối tìm kiếm phải hiện đúng giá trị đang lọc (bản nháp đồng bộ theo URL) → test ở Task 4.
2. Bấm "Tìm việc" khi bản nháp không đổi so với URL: không gọi API thừa, không đổi URL → test ở Task 4.
3. Lương chỉ có `salary_min` hoặc `salary_max`, tiền tệ không phải VND, hoặc số lẻ (15.500.000) → định dạng đúng, không ra "15.5 triệu" sai kiểu → test ở Task 1.
4. Request đếm số tin của công ty (trang chi tiết) hoặc request 50 tin (dải công ty/tổng số) lỗi → chỉ ẩn dòng/dải đó, trang vẫn dùng được → test ở Task 3 và Task 5.
5. Tên việc/tên công ty rất dài trên thẻ lưới 2 cột → cắt dòng (`lineClamp`), thẻ không tràn → kiểm tra bằng mắt ở Task 7 (dữ liệu thật có "Backend Developer (Python/Django)").

---

## Chuẩn bị (người thực hiện làm trước Task 1)

- PR 32 đã merge vào `main` (người dùng đồng ý khi duyệt kế hoạch). Kéo `main`, tạo nhánh `feature/frontend-peacock-redesign`, mang theo spec và plan này (commit `docs(frontend): thiết kế và kế hoạch giao diện Peacock`).
- `cd frontend && npm test` xanh trước khi sửa (ghi số test vào ledger).

### Task 1: Theme Peacock và định dạng lương

**Files:**
- Modify: `frontend/src/theme.js`
- Create: `frontend/src/utils/salary.js`, `frontend/src/components/SalaryText.jsx`
- Modify: `frontend/src/components/JobCard.jsx` (bỏ `formatSalary` cục bộ, re-export từ utils để import cũ không gãy), `frontend/src/pages/JobDetailPage.jsx` (import mới)
- Test: `frontend/src/utils/salary.test.js`

**Interfaces:**
- Produces: `formatSalary({ salary_min, salary_max, currency }, { short = false } = {}) -> string`; `SalaryText({ job, short, size, ...textProps })` — `<Text c="orange.9" fw={700}>`; `theme.colors.peacock`.

- [ ] **Step 1: Viết test hỏng** `salary.test.js`:

```js
expect(formatSalary({ salary_min: 20000000, salary_max: 30000000, currency: "VND" }, { short: true })).toBe("20 – 30 triệu");
expect(formatSalary({ salary_min: 15000000, currency: "VND" }, { short: true })).toBe("Từ 15 triệu");
expect(formatSalary({ salary_max: 20000000, currency: "VND" }, { short: true })).toBe("Đến 20 triệu");
expect(formatSalary({ salary_min: 15500000, salary_max: 20000000, currency: "VND" }, { short: true })).toBe("15,5 – 20 triệu");
expect(formatSalary({ salary_min: 2000, salary_max: 3000, currency: "USD" }, { short: true })).toBe("2.000 – 3.000 USD");
expect(formatSalary({ currency: "VND" }, { short: true })).toBe("Thỏa thuận");
expect(formatSalary({ salary_min: 20000000, salary_max: 30000000, currency: "VND" })).toBe("20.000.000 – 30.000.000 VND");
```

- [ ] **Step 2:** `cd frontend && npx vitest run src/utils/salary.test.js` → FAIL (module không tồn tại).
- [ ] **Step 3:** Viết `utils/salary.js` (rút gọn chỉ với VND: chia 1.000.000, `toLocaleString("vi-VN", { maximumFractionDigits: 1 })`); `SalaryText.jsx`; theme: thêm `colors.peacock`, `primaryColor: "peacock"`, `primaryShade: 7`. Sửa import ở `JobDetailPage.jsx`.
- [ ] **Step 4:** `npm test` → toàn bộ PASS (test cũ dùng `formatSalary` đầy đủ không đổi).
- [ ] **Step 5:** Commit `feat(frontend): theme màu Peacock và định dạng lương rút gọn`.

### Task 2: Thẻ việc làm mới, lưới 2 cột

**Files:**
- Modify: `frontend/src/components/JobCard.jsx`, `frontend/src/pages/HomePage.jsx` (chỉ phần render danh sách), `frontend/src/pages/CompanyPage.jsx` (chỉ phần `OpenJobs` render danh sách)
- Test: `frontend/src/pages/jobs.test.jsx`

**Interfaces:**
- Consumes: `SalaryText` (Task 1).
- Produces: `JobCard({ job })` (giữ tên/prop); `JobGrid({ jobs })` export từ `JobCard.jsx` — `SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md"`.

Thẻ (spec): `Card withBorder` nền trắng, `component={Link} to={/jobs/:id}`; hover: viền `peacock.2`, bóng `sm`, tên đổi `peacock.7` (CSS qua `classNames`/`styles` của Card hoặc file `JobCard.module.css` — dùng biến Mantine). Hàng 1: `Avatar` 40px (logo hoặc chữ viết tắt) + tên việc (`fw 700`, `lineClamp 2`) + "Tin mới" (`Badge size="xs" variant="light"`, cạnh tên) + tên công ty (`c="gray.7"`, `lineClamp 1`). Hàng nhãn: lương (`Badge` nền `orange.0` chữ `orange.9`, dạng `short`), tỉnh/thành, hạn nộp ("Còn N ngày" / "Hạn nộp hôm nay"; không có hạn thì bỏ). Dòng cuối: tối đa 3 kỹ năng `Badge variant="default"` nhỏ + "+N". Bỏ: nút "Xem chi tiết", nhãn hình thức/loại hình, "Đăng X trước".

- [ ] **Step 1: Sửa/viết test hỏng** trong `describe("Danh sách việc làm")`:
  - `it("job card shows short salary, province, deadline and at most 3 skills")`: JOB có 4 kỹ năng, lương 20–30 triệu VND → trong link thẻ có "20 – 30 triệu", tên tỉnh, "Python", text "+1"; `queryByText("Xem chi tiết")` null; `queryByText("Toàn thời gian")` null trong thẻ.
  - Test "guest sees jobs…" giữ assertion href thẻ.
- [ ] **Step 2:** `npx vitest run src/pages/jobs.test.jsx` → test mới FAIL.
- [ ] **Step 3:** Viết thẻ và `JobGrid`; thay `Stack` danh sách bằng `JobGrid` ở `HomePage` và `CompanyPage`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(frontend): thẻ việc làm gọn dạng lưới 2 cột`.

### Task 3: Dải "Công ty đang tuyển nhiều" và tổng số tin

**Files:**
- Modify: `frontend/src/components/FeaturedCompanies.jsx`
- Modify: `frontend/src/pages/HomePage.jsx` (gọi request 50 tin một lần ở trang, truyền xuống)
- Test: `frontend/src/pages/jobs.test.jsx`

**Interfaces:**
- Produces: `useLatestJobs() -> { data, loading, error }` (export từ `FeaturedCompanies.jsx`, gọi `GET /api/jobs?page_size=50`); `FeaturedCompanies({ latest })` — dải ngang `SimpleGrid cols={{ base: 1, sm: 3 }}`, tối đa **3** công ty, `component="section" aria-label="Công ty đang tuyển nhiều"`, mỗi công ty là link `/companies/:id` với tên + "N việc làm"; `rankCompanies(jobs, limit)` giữ nguyên. HomePage dùng `latest.data.count` cho dòng "N việc làm đang tuyển" (Task 4 hiển thị).

- [ ] **Step 1: Sửa test hỏng:** test "shows featured companies…" đổi sang `findByRole("region", { name: "Công ty đang tuyển nhiều" })`, text "2 việc làm", tối đa 3 link. Thêm `it("featured strip hides when the latest-jobs request fails, the list still shows")`: request `page_size=50` trả 503, request danh sách trả 1 tin → không có region, vẫn thấy thẻ.
- [ ] **Step 2:** chạy test → FAIL.
- [ ] **Step 3:** Viết `useLatestJobs`, dải ngang; xóa cột phải `Grid` ở HomePage.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(frontend): dải công ty đang tuyển nhiều dưới khối tìm kiếm`.

### Task 4: Khối tìm kiếm màu và hàng nút lọc (C + C1)

**Files:**
- Create: `frontend/src/components/JobFilters.jsx` (hàng nút lọc)
- Modify: `frontend/src/pages/HomePage.jsx`
- Test: `frontend/src/pages/jobs.test.jsx`

**Interfaces:**
- Consumes: `useLatestJobs` (Task 3), `update(changes)` hiện có trong HomePage.
- Produces: `JobFilters({ filters, options, onChange, onClear })` — `filters` là object query string hiện có; `onChange(changes)` = `update`.

Khối tìm kiếm (spec C): `Box` bo `lg`, gradient peacock, chữ trắng; `Title` "Tìm công việc phù hợp với bạn"; dòng phụ "N việc làm đang tuyển" (ẩn khi `latest` lỗi/đang tải); trong `Paper` trắng: `MultiSelect` kỹ năng (label ẩn "Kỹ năng", `searchable`, placeholder "Gõ kỹ năng: React, AWS…"), `Select` tỉnh/thành (label ẩn "Tỉnh/thành", `searchable`, `clearable`), `Button` "Tìm việc". Hai ô này là **bản nháp** (`useState`), đồng bộ lại khi `filters.skills`/`filters.province_code` đổi; bấm "Tìm việc" hoặc Enter trong form → `update({ skills, province_code })` chỉ khi khác URL.

Hàng nút (C1), `Group` dưới dải công ty: `Popover`/`Menu` cho "Hình thức" (`WORK_MODEL` options), "Loại hình" (`EMPLOYMENT_TYPES`), "Lương từ" (`NumberInput` "Lương tối thiểu" + `Select` tiền tệ, áp dụng khi Enter/nút "Áp dụng"). Nút: `Button variant="default" radius="xl" size="xs" rightSection={IconChevronDown}`; khi có giá trị: `variant="light"` và chữ là giá trị ("Toàn thời gian", "Từ 20 triệu" với VND / "Từ 2.000 USD"). "Xóa lọc" (`variant="subtle"`) khi có lọc — xóa mọi `FILTER_KEYS`. Bên phải: `Text c="dimmed" size="sm"` "Xếp theo tin mới nhất". Dưới: "**N** việc làm phù hợp" (`data-testid="job-count"`).

- [ ] **Step 1: Sửa/viết test hỏng:**
  - "guest sees jobs…": `job-count` có text "1 việc làm phù hợp".
  - `it("skills and province apply only when pressing Tìm việc")`: chọn tỉnh "TP. Hồ Chí Minh" → URL vẫn `""`; bấm button "Tìm việc" → URL `?province_code=79`, request cuối có `province_code=79`, `page=1`.
  - `it("search box shows the filters from the URL")`: mở `/?province_code=79&skills=python` → ô "Tỉnh/thành" có giá trị "TP. Hồ Chí Minh", ô kỹ năng có pill "Python".
  - `it("Tìm việc without changes does not refetch")`: bấm "Tìm việc" khi không đổi → số request danh sách không tăng.
  - `it("work model pill filters immediately and shows the chosen value")`: bấm nút "Hình thức", chọn "Từ xa" → URL `?work_model=remote`, nút có text "Từ xa".
  - "salary filter applies on Enter": mở nút "Lương từ" trước khi gõ; sau Enter URL `?salary_min=20000000`, nút hiện "Từ 20 triệu".
  - "choosing a filter…/clear": đổi sang nút "Xóa lọc".
  - Không còn radio sắp xếp: `queryByRole("radio")` null; có text "Xếp theo tin mới nhất".
- [ ] **Step 2:** chạy test → FAIL.
- [ ] **Step 3:** Viết `JobFilters.jsx` và khối tìm kiếm trong HomePage (giữ `readPage`, `update`, xử lý 404 trang cũ, cảnh báo lỗi danh mục).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(frontend): khối tìm kiếm màu và hàng nút lọc cho danh sách việc làm`.

### Task 5: Trang chi tiết việc (D1)

**Files:**
- Modify: `frontend/src/pages/JobDetailPage.jsx`, `frontend/src/components/ApplyButton.jsx` (chỉ thêm prop)
- Create: `frontend/src/components/SectionTitle.jsx` (tiêu đề có vạch peacock bên trái; dùng lại ở Task 6)
- Test: `frontend/src/pages/jobs.test.jsx`

**Interfaces:**
- Consumes: `SalaryText`, `formatSalary` (Task 1).
- Produces: `ApplyButton({ jobId, disabled = false, size, fullWidth })` — chuyển `size`, `fullWidth` vào mọi `Button` nó render; nhãn giữ nguyên ("Nộp hồ sơ", "Đăng nhập để nộp hồ sơ", "Đã nộp hồ sơ") vì test của B dựa vào. `SectionTitle({ children })`.

Bố cục (spec D1): BackLink; `Grid` 8/4 (`base: 12`). Trái: `Card` tóm tắt — `Title order={2}` tên việc; `SimpleGrid cols={{ base: 1, xs: 3 }}` 3 ô (`ThemeIcon variant="light" radius="xl"` + nhãn mờ + giá trị): "Mức lương" (`SalaryText` đầy đủ), "Địa điểm", "Hạn nộp" ("Còn N ngày" / "Hạn nộp hôm nay" / ngày dd/mm/yyyy nếu đã quá hạn / "Không thời hạn"); `ApplyButton size="md" fullWidth`; Alert đóng/hết hạn giữ nguyên, đặt trong khối này. `Card` nội dung: `SectionTitle` "Mô tả công việc", "Yêu cầu", "Kỹ năng" (Badge). Phải: `Card` công ty (Avatar, tên, "N tin đang tuyển" từ `GET /api/jobs?employer_id=…&page_size=1` → `count`, ẩn khi lỗi/đang tải, nút "Xem công ty" → `/companies/:id`); `Card` "Thông tin chung" (Hình thức, Loại hình, Ngày đăng).

- [ ] **Step 1: Sửa/viết test hỏng** trong `describe("Chi tiết tin")`:
  - "shows the job…": thêm thấy "Mức lương", "20.000.000 – 30.000.000 VND", "Địa điểm", "Còn", link "Xem công ty" → `/companies/${EMPLOYER}`, text "3 tin đang tuyển" (mock `GET /api/jobs` với `employer_id` trả `count: 3`).
  - `it("company job count hides when its request fails")`: request đếm trả 503 → không có "tin đang tuyển", vẫn có nút "Đăng nhập để nộp hồ sơ".
  - Các test closed/expired/404 giữ nguyên.
- [ ] **Step 2:** chạy test → FAIL.
- [ ] **Step 3:** Viết `SectionTitle`, thêm prop `ApplyButton`, dựng lại trang.
- [ ] **Step 4:** `npm test` → PASS (kể cả `candidate.test.jsx` của B).
- [ ] **Step 5:** Commit `feat(frontend): trang chi tiết việc có khối tóm tắt và nút nộp hồ sơ lớn`.

### Task 6: Trang công ty (E)

**Files:**
- Modify: `frontend/src/pages/CompanyPage.jsx`
- Test: `frontend/src/pages/jobs.test.jsx`

**Interfaces:**
- Consumes: `JobGrid` (Task 2), `SectionTitle` (Task 5).

Bố cục (spec E): `Paper withBorder radius="lg"` gồm dải bìa cao ~110px (gradient peacock) và phần đầu: `Avatar` 88px nền trắng viền trắng 4px, bóng `md`, kéo lên `mt={-44}`; cạnh đó tên (`Title order={2}`), website (giữ `safeHttpUrl`, tab mới), "N việc làm đang tuyển" (lấy từ `OpenJobs` → nâng `count` lên bằng callback `onCount` hoặc để `OpenJobs` tự hiện; người làm chọn, không thêm request). `Card` "Giới thiệu công ty" với `SectionTitle`; rỗng → "Công ty chưa có phần giới thiệu.". `SectionTitle` "Việc làm đang tuyển (N)" + `JobGrid` + phân trang như cũ.

- [ ] **Step 1: Sửa test hỏng:** "shows the public profile…": thấy heading tên công ty, text "Giới thiệu công ty", heading/text "Việc làm đang tuyển (1)", link thẻ tới `/jobs/:id`. Test rỗng/404 giữ.
- [ ] **Step 2:** chạy test → FAIL.
- [ ] **Step 3:** Dựng lại trang.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(frontend): trang công ty có ảnh bìa màu và tin dạng lưới`.

### Task 7: Tài liệu, build và kiểm tra bằng mắt

**Files:**
- Modify: `docs/frontend/wireframes.md` (mục `/`, `/jobs/:id`, `/companies/:id`: mô tả bố cục mới; ghi màu Peacock + lương cam)

- [ ] **Step 1:** Cập nhật wireframes.
- [ ] **Step 2:** `cd frontend && npm test && npm run build` → PASS, build không lỗi.
- [ ] **Step 3:** Chạy `npm run dev` (chế độ giả lập) với backend `docker compose up`; xem ở 1366×900 và 375×812: `/`, một `/jobs/:id`, một `/companies/:id`, và 1 trang ứng viên + 1 trang nhà tuyển dụng (chỉ đổi màu, không vỡ). Kiểm tra Review Focus 1 và 5 bằng tay. Ghi kết quả vào ledger.
- [ ] **Step 4:** Commit `docs(frontend): cập nhật wireframe giao diện Peacock`.
