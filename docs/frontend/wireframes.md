# Wireframe frontend

Khung bố cục các màn hình chính để A, B và C thống nhất trước khi làm nội dung ở Đợt 2.
Chi tiết từng trường lấy theo `docs/openapi`. Tên component trong khung là component có sẵn ở `frontend/src/components`.

## Bảng route

| Đường dẫn | Trang | Ai xem | Người làm nội dung |
|---|---|---|---|
| `/` | Danh sách việc làm, tìm kiếm | Công khai | A – Thủy |
| `/jobs/:id` | Chi tiết tin, nút nộp hồ sơ | Công khai | A – Thủy (nộp hồ sơ: B – Lưu) |
| `/companies/:id` | Hồ sơ công ty | Công khai | A – Thủy |
| `/login`, `/register` | Đăng nhập, đăng ký (chọn vai trò) | Khách | C – Thông |
| `/notifications` | Thông báo | Đã đăng nhập | B – Lưu |
| `/candidate/profile` | Hồ sơ ứng viên: thông tin, kỹ năng, kinh nghiệm, địa chỉ | `candidate` | B – Lưu (việc 25) |
| `/candidate/applications` | Hồ sơ đã nộp | `candidate` | B – Lưu |
| `/candidate/recommendations` | Việc làm gợi ý | `candidate` | B – Lưu |
| `/employer/company` | Hồ sơ công ty của tôi | `employer` | A – Thủy |
| `/employer/jobs` | Tin của tôi | `employer` | A – Thủy |
| `/employer/jobs/new`, `/employer/jobs/:id/edit` | Đăng / sửa tin | `employer` | A – Thủy |
| `/employer/applications` | Hồ sơ nhận được | `employer` | B – Lưu |
| `/employer/applications/:id` | Chi tiết hồ sơ: duyệt / từ chối, tải CV | `employer` | B – Lưu |
| `/status` | Trạng thái 4 service (không có trong menu) | Mọi người | C – Thông |
| `*` | 404 | Mọi người | C – Thông |

## Layout chung

Desktop (từ 48em trở lên):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [≡] Recruitment Cloud   Việc làm  <menu theo vai trò>        (🔔 3)  (N) │  ← AppShell.Header, cao 60
├──────────────────────────────────────────────────────────────────────────┤
│  PageHeader: Tiêu đề trang                           [Nút hành động]     │
│  Mô tả ngắn                                                              │
│                                                                          │
│  Nội dung trang (Container lg, nền xám nhạt, thẻ Card viền mảnh)         │
└──────────────────────────────────────────────────────────────────────────┘
```

- Menu ứng viên: Việc làm · Hồ sơ của tôi · Việc đã nộp · Gợi ý cho tôi.
- Menu nhà tuyển dụng: Việc làm · Công ty · Tin tuyển dụng · Hồ sơ nhận được.
- Khách: bên phải là [Đăng nhập] [Đăng ký]. Đã đăng nhập: chuông (số chưa đọc, `GET /api/notifications/unread-count`) và avatar mở menu (tên, vai trò, Đăng xuất).

Mobile: menu thu vào nút [≡], mở `Drawer` bên trái; nút [Đăng ký] ẩn, chỉ còn [Đăng nhập].

## Đăng nhập, đăng ký (`/login`, `/register`)

```
Đăng nhập                         Đăng ký                              Xác nhận email
┌──────────────────────────┐      ┌──────────────────────────────┐     ┌──────────────────────────────┐
│ Email [...............]  │      │ Bạn là [Ứng viên|Nhà tuyển dụng]│   │ Đã gửi mã tới a@example.com  │
│ Mật khẩu [............]  │      │ Email [...................]   │     │ Mã xác nhận [......]         │
│ [Đăng nhập]              │      │ Mật khẩu [................]   │     │ [Gửi lại mã]   [Xác nhận]    │
│ Chưa có tài khoản? Đăng ký│     │ Nhập lại mật khẩu [.......]   │     └──────────────────────────────┘
└──────────────────────────┘      │ [Đăng ký]                     │
                                  └──────────────────────────────┘
```

- Cognito User Pool qua `aws-amplify` (`src/auth/cognito.js`), đăng nhập SRP. Vai trò ghi vào `custom:role`, không đổi được sau khi đăng ký.
- Mật khẩu: tối thiểu 8 ký tự, có chữ thường, chữ hoa, số (kiểm tra trước ở trình duyệt). Mã xác nhận 6 chữ số gửi qua email.
- Xác nhận xong tự đăng nhập; đăng nhập tài khoản chưa xác nhận thì chuyển sang bước nhập mã. Sau đăng nhập gọi `GET /api/users/me`.
- Request gửi `Authorization: Bearer <ID token>`; Amplify tự làm mới token, không làm mới được thì báo hết phiên và về `/login`.
- `npm run dev` (chế độ thử): trang đăng nhập có nút "Vào thử", trang đăng ký chỉ hướng dẫn dùng nút đó.

## Danh sách việc làm (`/`)

```
Việc làm
Tìm việc theo địa điểm, kỹ năng, mức lương và hình thức làm việc.

┌──────────────────────────────────────────────────────────────────────────────┐
│ [🔍 Kỹ năng ▾] [📍 Tỉnh/thành ▾] [💻 Hình thức ▾] [💼 Loại hình ▾] [💵 Lương tối thiểu|VND ▾] [Tìm kiếm] │
└──────────────────────────────────────────────────────────────────────────────┘
Tìm thấy 42 việc làm phù hợp với yêu cầu của bạn.
──────────────────────────────────────────────────────────────────────────────
Ưu tiên hiển thị: (●) Tin mới nhất  ( ) Cần tuyển gấp  ( ) Lương cao nhất   [Xóa bộ lọc]
                                       (khóa)            (khóa)
                                                     ┌─ Công ty nổi bật ────────┐
┌───────────────────────────────────────────────┐    │ [Logo] Công ty ABC       │
│ [Logo] Backend Developer      15 – 25 triệu VND│    │        2 tin tuyển dụng  │
│        Công ty ABC                             │    ├──────────────────────────┤
│        [Toàn thời gian][Kết hợp][Python][SQL]  │    │ [Logo] Công ty XYZ       │
│        📍 Hà Nội   ⏱ Còn 12 ngày để ứng tuyển  │    │        1 tin tuyển dụng  │
└───────────────────────────────────────────────┘    └──────────────────────────┘
┌───────────────────────────────────────────────┐
│ ...                                            │
└───────────────────────────────────────────────┘
                  [‹] 1 2 3 [›]   (phân trang theo JobPage: count, next, previous)
```

- Bố cục kiểu TopCV: các ô lọc có icon, không nhãn, nằm ngang một hàng (hết chỗ thì xuống dòng); ô Kỹ năng đứng ở vị trí ô tìm kiếm.
  [Tìm kiếm] áp dụng ô lương (các ô khác lọc ngay khi chọn). "Ưu tiên hiển thị": `GET /api/jobs` chỉ sắp theo tin mới nhất nên hai kiểu còn lại bị khóa.
  Danh sách tin xếp dọc ở cột trái (8/12),
  "Công ty nổi bật" ở cột phải (4/12, dính khi cuộn). Màn hình hẹp: cột phải xuống dưới danh sách.
- Thẻ tin (nền indigo nhạt của theme, bấm đâu cũng mở `/jobs/:id`): logo trong khung trắng bên trái; hàng nhãn trên cùng
  ("Tin mới" nếu đăng trong 3 ngày, loại hình, hình thức); tên tin; lương ở góc phải; công ty; "Đăng N phút/giờ/ngày trước"
  (từ `created_at`, vì JobSummary không có `updated_at`); tối đa 3 kỹ năng dạng chip + "N+"; tỉnh; "Còn N ngày để ứng tuyển"
  (từ `deadline`); nút [Xem chi tiết]. Không có nhãn "Nổi bật" và nút lưu tin vì chưa có dữ liệu/API tương ứng.
- "Công ty nổi bật": chưa có API xếp hạng công ty nên lấy `GET /api/jobs?page_size=50` (50 tin mới nhất, không lọc),
  đếm tin theo `employer_id`, hiện tối đa 5 công ty nhiều tin nhất, link `/companies/:employer_id`. Lỗi hoặc chưa có tin thì ẩn khung.
- Bộ lọc nằm trên URL (`?province_code=01&skills=python,sql&page=2`) để chia sẻ link và dùng nút Back; đổi bộ lọc thì về trang 1.
  Lương lọc khi rời ô hoặc nhấn Enter; `currency` chỉ gửi kèm `salary_min`.
- Chưa có ô từ khóa: `GET /api/jobs` chưa có tham số tìm theo chữ (Full-text Search làm ở Đợt 3).

Không có kết quả: `EmptyState` "Không tìm thấy việc làm phù hợp". Ứng viên đã đăng nhập: ghi sự kiện `CLICK` khi bấm thẻ (`POST /api/recommendations/events`).

## Chi tiết tin (`/jobs/:id`)

```
Backend Developer                                     [Nộp hồ sơ]
Công ty ABC (link /companies/:employer_id) · Hà Nội · Hạn nộp 31/12
┌──────────────────────────────────────┐ ┌─────────────────────────┐
│ Mô tả công việc                      │ │ Mức lương               │
│ ...                                  │ │ 15.000.000 – 25.000.000 │
│ Yêu cầu                              │ │ Hình thức: Kết hợp      │
│ ...                                  │ │ Loại: Toàn thời gian    │
│                                      │ │ Kỹ năng: [Python][SQL]  │
└──────────────────────────────────────┘ └─────────────────────────┘
```

- [Nộp hồ sơ] (B, component `ApplyButton`): chỉ ứng viên; khách bấm thì về `/login` rồi quay lại; nhà tuyển dụng không thấy nút. Đã nộp (`GET /api/applications/mine?job_id=`) thì hiện [Đã nộp hồ sơ]. Mở `Modal`: chọn CV (upload qua `POST /api/applications/uploads`), thư giới thiệu, ô đồng ý chia sẻ email với nhà tuyển dụng, gửi `POST /api/applications`.
- Ứng viên mở trang: ghi sự kiện `VIEW`.
- Tin `Closed` hoặc quá hạn (theo giờ Việt Nam) vẫn xem được, có thông báo và nút nộp hồ sơ bị khóa. Tin không có / `Draft`: "Không tìm thấy tin tuyển dụng".
- Khung "Về công ty" lấy `GET /api/users/{employer_id}/company-profile`; lỗi thì dùng `company_name` sao chép trong tin. Kỹ năng bấm được, về `/?skills=<slug>`.
- Sự kiện `VIEW`/`CLICK`: chưa gửi vì Recommendation Service chưa có `POST /api/recommendations/events`.

## Hồ sơ công ty (`/companies/:id`)

```
[Logo] Công ty ABC
       https://abc.vn
┌──────────────────────────────────────────────────────────────┐
│ Giới thiệu                                                   │
│ ...                                                          │
└──────────────────────────────────────────────────────────────┘
Việc đang tuyển (3)
[JobCard] [JobCard] [JobCard]
              [‹] 1 2 [›]
```

- `:id` là Cognito sub của nhà tuyển dụng. Hồ sơ: `GET /api/users/{id}/company-profile` (404 → "Không tìm thấy công ty");
  tin: `GET /api/jobs?employer_id={id}` (chỉ tin đang tuyển, chưa quá hạn).

## Hồ sơ ứng viên (`/candidate/profile`)

```
Hồ sơ của tôi
[Thông tin] [Kỹ năng] [Kinh nghiệm] [Địa chỉ]          ← Tabs
┌──────────────────────────────────────────────────────────────┐
│ Thông tin: avatar, họ tên, số điện thoại, giới thiệu   [Lưu] │
│ Kỹ năng: MultiSelect từ /api/jobs/skills + số năm      [Lưu] │
│ Kinh nghiệm: danh sách thẻ + [Thêm] (Modal form)              │
│ Địa chỉ: tỉnh → xã/phường (/api/users/provinces/...)          │
└──────────────────────────────────────────────────────────────┘
```

- Mở trang gọi `GET /api/users/me` trước (lần đầu User Service tạo bản ghi `users`), có `has_profile` thì tải hồ sơ.
- Chưa có hồ sơ: tab Kỹ năng, Kinh nghiệm khóa tới khi lưu tab Thông tin (API trả 400 nếu chưa có hồ sơ).
- Không có tab CV: CV upload riêng cho từng lần nộp hồ sơ (Modal [Nộp hồ sơ]), xem lại ở `/candidate/applications`.

## Đăng / sửa tin (`/employer/jobs/new`, `/employer/jobs/:id/edit`)

```
Đăng tin mới                               [Lưu nháp] [Đăng tin]
┌──────────────────────────────────────────────────────────────┐
│ Tiêu đề ....................................................  │
│ Loại [Toàn thời gian ▾]   Hình thức [Kết hợp ▾]              │
│ Lương từ [......] đến [......] [VND ▾]   Hạn nộp [📅]        │
│ Tỉnh/thành [Hà Nội ▾]     Kỹ năng [Python × SQL × ▾]          │
│ Mô tả (Textarea) .............................................│
│ Yêu cầu (Textarea) ...........................................│
└──────────────────────────────────────────────────────────────┘
```

Lỗi validate từ API (`ApiError.fieldErrors`) hiện ngay dưới từng ô qua `form.setErrors`.

## Tin của tôi (`/employer/jobs`)

```
Tin tuyển dụng                                        [+ Đăng tin]
[Tất cả] [Nháp] [Đang tuyển] [Đã đóng]                ← SegmentedControl
┌──────────────────────────────┬─────────────┬────────┬───────────┐
│ Tiêu đề                      │ Trạng thái  │ Hồ sơ  │           │
├──────────────────────────────┼─────────────┼────────┼───────────┤
│ Backend Developer            │ StatusBadge │ 12     │ [Sửa] [⋯] │
└──────────────────────────────┴─────────────┴────────┴───────────┘
```

Ghi chú triển khai: bảng hiện có cột Tiêu đề, Trạng thái, Hạn nộp, Ngày đăng; cột **Hồ sơ** (số hồ sơ mỗi tin) chưa làm vì `JobSummary` không trả số hồ sơ, sẽ thêm khi Application Service có API đếm. [⋯] gồm Đăng tin (tin nháp) và Đóng tin (có xác nhận); tin đã đóng không sửa được. Đăng tin mới: chưa có hồ sơ công ty thì hiện cảnh báo kèm link tới `/employer/company` và khóa nút gửi.

## Hồ sơ nhận được (`/employer/applications`) và chi tiết

```
Hồ sơ nhận được
[Tin: Tất cả ▾] [Trạng thái: Tất cả ▾]
┌────────────────┬──────────────────┬──────────┬─────────────┐
│ Ứng viên       │ Tin              │ Ngày nộp │ Trạng thái  │
├────────────────┼──────────────────┼──────────┼─────────────┤
│ Nguyễn Văn A   │ Backend Developer│ 01/12    │ StatusBadge │  → /employer/applications/:id
└────────────────┴──────────────────┴──────────┴─────────────┘

Chi tiết hồ sơ                         [Tải CV] [Từ chối] [Duyệt]
┌──────────────────────────────┐ ┌──────────────────────────────┐
│ Thông tin ứng viên, kỹ năng  │ │ Lịch sử trạng thái (Timeline) │
│ Thư giới thiệu               │ │ Pending → Reviewed → ...      │
└──────────────────────────────┘ └──────────────────────────────┘
```

Đổi trạng thái: `PATCH /api/applications/{id}/status` (Reviewed, Interviewing, Approved, Rejected), có `Modal` xác nhận.

Ghi chú triển khai: ô lọc tin lấy 50 tin đầu của `GET /api/jobs/mine`; bộ lọc `job_id`, `status`, `page` nằm trên URL nên trang khác có thể link sẵn `?job_id=`. Trang chi tiết chỉ hiện các nút chuyển trạng thái hợp lệ ([Đánh dấu đã xem], [Mời phỏng vấn], [Từ chối], [Duyệt]); hộp xác nhận có ô lời nhắn tùy chọn (lưu vào lịch sử, tối đa 1000 ký tự); gặp 409 thì tải lại hồ sơ. Kỹ năng và kinh nghiệm lấy từ `GET /api/users/{candidate_id}/candidate-profile`; tên và email ứng viên là bản sao lúc nộp trong hồ sơ. Ứng viên xem danh sách tương tự ở `/candidate/applications` (lọc trạng thái, bấm [Chi tiết] mở `Modal` có lịch sử trạng thái và [Xem CV đã nộp]; không có nút duyệt).

## Thông báo (`/notifications`)

```
Thông báo                                   [Đánh dấu tất cả đã đọc]
┌──────────────────────────────────────────────────────────────┐
│ ● Hồ sơ của bạn đã được duyệt            2 giờ trước          │  ← chưa đọc: chấm màu chủ đạo, chữ đậm
│   Backend Developer – Công ty ABC                             │
├──────────────────────────────────────────────────────────────┤
│   Có hồ sơ mới cho tin Backend Developer  hôm qua             │
└──────────────────────────────────────────────────────────────┘
```

Bấm một thông báo: `PATCH /api/notifications/{id}/read` rồi mở trang liên quan.
