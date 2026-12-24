# Wireframe frontend

Khung bố cục các màn hình chính để A, B và C thống nhất trước khi làm nội dung ở Đợt 2.
Chi tiết từng trường lấy theo `docs/openapi`. Tên component trong khung là component có sẵn ở `frontend/src/components`.

## Bảng route

| Đường dẫn | Trang | Ai xem | Người làm nội dung |
|---|---|---|---|
| `/` | Trang chủ: câu tìm kiếm, việc mới đăng, công ty, các bước bắt đầu | Công khai | B – Lưu |
| `/jobs` | Danh sách việc làm, tìm kiếm | Công khai | A – Thủy |
| `/about` | Về chúng tôi: hành trình một hồ sơ qua AWS, 5 dịch vụ, nhóm | Công khai | B – Lưu |
| `/policy` | Chính sách sử dụng (link ở footer) | Công khai | B – Lưu |
| `/privacy` | Chính sách bảo mật: dữ liệu lưu, ai xem được, bảo vệ, thời gian lưu (link ở footer) | Công khai | B – Lưu |
| `/jobs/:id` | Chi tiết tin, nút nộp hồ sơ | Công khai | A – Thủy (nộp hồ sơ: B – Lưu) |
| `/companies/:id` | Hồ sơ công ty | Công khai | A – Thủy |
| `/login`, `/register` | Đăng nhập, đăng ký (chọn vai trò) | Khách | C – Thông |
| `/notifications` | Thông báo | Đã đăng nhập | B – Lưu |
| `/account/password` | Đổi mật khẩu (mật khẩu hiện tại + mật khẩu mới, Cognito ChangePassword); mở từ menu avatar | Đã đăng nhập | B – Lưu |
| `/candidate/profile` | Hồ sơ ứng viên: thông tin, kỹ năng, kinh nghiệm, địa chỉ | `candidate` | B – Lưu (việc 25) |
| `/candidate/applications` | Hồ sơ đã nộp | `candidate` | B – Lưu |
| `/candidate/recommendations` | Chuyển sang `/jobs?view=recommended` (trang cũ, giữ cho link cũ) | `candidate` | B – Lưu |
| `/employer/company` | Hồ sơ công ty của tôi | `employer` | A – Thủy |
| `/employer/jobs` | Tin của tôi | `employer` | A – Thủy |
| `/employer/jobs/new`, `/employer/jobs/:id/edit` | Đăng / sửa tin | `employer` | A – Thủy |
| `/employer/applications` | Hồ sơ nhận được | `employer` | B – Lưu |
| `/employer/applications/:id` | Chi tiết hồ sơ: duyệt / từ chối, tải CV | `employer` | B – Lưu |
| `/admin` | Tổng quan: tin chờ duyệt mới nhất và số liệu (`/admin/stats` cũ chuyển về đây) | `admin` | C – Thông |
| `/admin/jobs` | Kiểm duyệt tin: `?status`, `?q`, `?page`, `?job` (tin đang đọc) | `admin` | C – Thông |
| `/admin/accounts` | Tài khoản: tìm, lọc, khóa, mở khóa | `admin` | C – Thông |
| `/status` | Trạng thái 4 service (không có trong menu) | Mọi người | C – Thông |
| `*` | 404 | Mọi người | C – Thông |

## Layout chung

Desktop (từ 75em, 1200px trở lên; hẹp hơn thì menu thu vào nút [≡]):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [≡] [logo] JobStream    Việc làm  <menu theo vai trò>        (🔔 3)  (N) │  ← AppShell.Header, cao 60
├──────────────────────────────────────────────────────────────────────────┤
│  PageHeader: Tiêu đề trang                           [Nút hành động]     │
│  Mô tả ngắn                                                              │
│                                                                          │
│  Nội dung trang (Container lg, nền xám nhạt, thẻ Card trắng viền mảnh)   │
└──────────────────────────────────────────────────────────────────────────┘
```

- Tên web **JobStream**, biểu tượng ở `frontend/public/logo.png` (nền trong suốt), chữ hai màu như logo. Tab trình duyệt dùng
  `favicon.ico` và các PNG trong `frontend/public` (khai báo ở `index.html`).
- Logo luôn về trang chủ `/`. Đã đăng nhập: avatar góc phải mở menu tài khoản: avatar + tên + vai trò, [Đổi ảnh đại diện],
  các trang theo vai trò (ứng viên: Hồ sơ của tôi · Việc đã nộp · Gợi ý việc làm; nhà tuyển dụng: Công ty · Tin tuyển dụng ·
  Hồ sơ nhận được), Đổi mật khẩu (`/account/password`, cả ba vai trò), Đăng xuất.
  Đổi ảnh: upload qua `POST /api/applications/uploads` rồi `PUT` lại hồ sơ với key mới (ứng viên `avatar_key`, nhà tuyển dụng
  `logo_key` của công ty); chưa có hồ sơ thì chuyển tới trang hồ sơ. Avatar góc phải hiện ảnh mới ngay. Form hồ sơ đang mở nhận
  key mới qua sự kiện `rcp:avatar-changed`, nên bấm "Lưu" sau đó không đặt lại ảnh cũ.
- Điện thoại: tên web cỡ chữ nhỏ, một dòng; dưới 360px chỉ còn biểu tượng logo để chuông và avatar không bị đè.
- Mở trang mới (bấm link hoặc gõ địa chỉ) thì cuộn lên đầu; bấm Quay lại hoặc tải lại trang thì về vị trí cũ (`ScrollRestoration` với khóa trong `src/utils/scroll.js`).
- Khách: Trang chủ · Về chúng tôi · Việc làm.
- Menu ứng viên: Trang chủ · Về chúng tôi · Việc làm · Hồ sơ của tôi · Việc đã nộp.
- Menu nhà tuyển dụng: Trang chủ · Về chúng tôi · Việc làm · Công ty · Tin tuyển dụng · Hồ sơ nhận được.
- Khu vực quản trị (`/admin`, vai trò `admin`) dùng khung riêng `AdminLayout`: menu bên nền peacock đậm (Tổng quan, Kiểm duyệt tin
  kèm số tin chờ duyệt, Tài khoản, Xem trang tuyển dụng), không có menu công khai và footer; dưới 62em menu thu vào ngăn kéo.
  Trang Kiểm duyệt chia hai cột: danh sách bên trái, nội dung và nút xử lý bên phải; mặc định mở thẻ Chờ duyệt, xử lý xong thì mở
  tin kế tiếp. Dưới 62em hiện danh sách trước, bấm một tin mới hiện nội dung.
- Footer nền peacock: JobStream + 3 biểu tượng YouTube, Facebook, Instagram; Liên hệ (email nhóm trưởng, số điện thoại, địa chỉ
  97 Man Thiện); Về JobStream (Về chúng tôi, Tin tức, Cơ hội nghề nghiệp); Điều khoản (Chính sách → `/policy`, Bảo mật → `/privacy`);
  dòng bản quyền. Mục chưa có trang (Tin tức, Cơ hội nghề nghiệp) hiện dạng chữ, không làm link.
- Khách: bên phải là [Đăng nhập] [Đăng ký]. Đã đăng nhập: chuông (số chưa đọc, `GET /api/notifications/unread-count`) và avatar mở menu tài khoản (như trên).

Mobile: menu thu vào nút [≡], mở `Drawer` bên trái; nút [Đăng ký] ẩn, chỉ còn [Đăng nhập].

Màu (`src/theme.js`): màu chính là xanh công `peacock` (đậm `peacock.7` #0e7c93) cho nút, link, nhãn; mức lương dùng `orange.9` trên nền `orange.0`
(component `SalaryText`). Không viết mã màu trong component.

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

## Trang chủ (`/`)

```
┌─ khối xanh công đậm (peacock.9) ─────────────────────────────────────────┐
│ Bạn muốn làm việc gì?                                                     │
│ 62 việc làm đang tuyển, từ kế toán, bán hàng tới lập trình.               │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ 🔍 Chức danh hoặc kỹ năng…        │ 📍 Mọi tỉnh/thành ▾ │ [Tìm việc] │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
│ Được tuyển nhiều: (Python) (SQL) (Excel nâng cao) …                       │
└──────────────────────────────────────────────────────────────────────────┘
Việc mới đăng                                           Xem tất cả việc làm
[thẻ tin] [thẻ tin]   (6 tin mới nhất, JobGrid)
Công ty đang tuyển nhiều   (FeaturedCompanies)
Bắt đầu chỉ với ba bước
 Nếu bạn đang tìm việc ①②③ [Đăng ký…]   Nếu bạn đang tuyển người ①②③ [Đăng ký…]
```

- [Tìm việc] chuyển sang `/jobs?q=…&province_code=…` (bỏ tham số rỗng). Tên tỉnh trong ô bỏ tiền tố "Thành phố"/"Tỉnh".
- Một request `GET /api/jobs?page_size=50` (dùng chung với dải công ty) cho: tổng số tin, 6 tin mới nhất, 8 kỹ năng xuất hiện nhiều nhất
  (mỗi kỹ năng link `/jobs?skills=<slug>`). Request lỗi thì ẩn mục "Việc mới đăng", ô tìm kiếm vẫn dùng được.
- Nút cuối mỗi cột: khách thấy "Đăng ký tài khoản…"; ứng viên thấy "Mở hồ sơ của tôi", nhà tuyển dụng thấy "Đăng tin mới" ở cột của mình.

## Về chúng tôi (`/about`)

Trang giới thiệu ngắn, nội dung tĩnh, không gọi API. Mỗi khối dưới banner trượt lên và hiện dần khi cuộn tới
(IntersectionObserver); người dùng bật giảm chuyển động hoặc trình duyệt không hỗ trợ thì hiện ngay.

1. Banner xanh đậm: đường dẫn "Trang chủ / Về chúng tôi", tiêu đề, một câu giới thiệu, nút [Xem việc làm] [Gặp đội ngũ];
   bên phải là sơ đồ đường đi request (Trình duyệt → CloudFront → API Gateway → ECS → RDS/DynamoDB, ECS → SQS → Lambda → SES),
   vẽ ra một lần khi mở trang.
2. Ba câu định vị chữ lớn, thụt dần, hiện từng câu.
3. Ba cột số (20.000+ dòng mã nguồn, 728 bài kiểm thử tự động, 113 tài nguyên AWS trong Terraform), đếm lên khi cuộn tới.
   Số lấy từ repo (12/2026); chỉ số dòng mã làm tròn xuống.
4. Tầm nhìn, Sứ mệnh, Cách làm xếp từ trên xuống: cột trái biểu tượng và tên căn giữa, cột phải một đoạn mô tả;
   mỗi hàng hiện riêng khi cuộn tới.
5. Đội ngũ: Thanh Thủy, Nhật Lưu, Minh Thông; chữ viết tắt tên và tối đa 2 dòng ngắn về phần phụ trách.
6. Khối mời [Tạo tài khoản] [Xem việc làm].

## Danh sách việc làm (`/jobs`)

```
┌─ khối màu (gradient peacock 9 → 6) ──────────────────────────────────────────┐
│ Tìm công việc phù hợp với bạn                                                │
│ 1.234 việc làm đang tuyển                                                    │
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │ 🔍 Gõ kỹ năng: React, AWS…        │ 📍 Tất cả tỉnh/thành ▾ │ [Tìm việc] │ │
│ └──────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
Công ty đang tuyển nhiều
┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐
│ [Logo] Công ty ABC  │ │ [Logo] Công ty XYZ  │ │ [Logo] Công ty DEF  │
│        5 việc làm   │ │        3 việc làm   │ │        2 việc làm   │
└─────────────────────┘ └─────────────────────┘ └─────────────────────┘
(Hình thức ▾) (Loại hình ▾) (Lương từ ▾)  Xóa lọc            Xếp theo tin mới nhất
42 việc làm phù hợp
┌──────────────────────────────────┐ ┌──────────────────────────────────┐
│ [Logo] Backend Developer [Tin mới]│ │ [Logo] Frontend Developer        │
│        Công ty ABC               │ │        Công ty XYZ               │
│ [15 – 25 triệu] [📍 Hà Nội] [⏱ Còn 12 ngày]│ │ ...                     │
│ [Python] [SQL] [Docker] [+1]     │ │                                  │
└──────────────────────────────────┘ └──────────────────────────────────┘
                  [‹] 1 2 3 [›]   (phân trang theo JobPage: count, next, previous)
```

- Khối tìm kiếm: ô kỹ năng (chọn nhiều, gõ để tìm) và ô tỉnh/thành là **bản nháp**, chỉ lọc khi bấm [Tìm việc] hoặc Enter;
  khi URL đổi (Back, link chia sẻ) hai ô hiện lại đúng bộ lọc. Bấm [Tìm việc] mà không đổi gì thì không gọi lại API.
  Dòng "N việc làm đang tuyển" là tổng số tin (không lọc), lấy `count` của request 50 tin bên dưới; lỗi thì ẩn.
- "Công ty đang tuyển nhiều": chưa có API xếp hạng công ty nên lấy `GET /api/jobs?page_size=50` (50 tin mới nhất, không lọc),
  đếm tin theo `employer_id`, hiện tối đa 3 công ty, link `/companies/:employer_id`. Lỗi hoặc chưa có tin thì ẩn dải.
- Hàng nút lọc lọc ngay khi chọn: Hình thức, Loại hình (chọn lại mục đang chọn để bỏ); Lương từ mở ô số + tiền tệ (mặc định VND),
  áp dụng khi Enter hoặc [Áp dụng]. Nút đang lọc tô nền xanh nhạt và hiện giá trị ("Từ xa", "Từ 20 triệu", "Từ 2.000 USD").
  [Xóa lọc] xóa mọi bộ lọc. Ô chọn "Sắp xếp" ở bên phải (Mới nhất, Liên quan nhất chỉ khi có từ khóa, Lương cao nhất) → tham số `ordering`.
- Thẻ tin (lưới 2 cột, 1 cột trên điện thoại; nền trắng viền mảnh, rê chuột thì viền xanh, có bóng, tên đổi màu; bấm đâu cũng mở
  `/jobs/:id`): logo 44px, tên (tối đa 2 dòng) + "Tin mới" nếu đăng trong 3 ngày, công ty; nhãn lương rút gọn (cam), tỉnh,
  "Còn N ngày"/"Hạn nộp hôm nay"; tối đa 3 kỹ năng + "+N". Hình thức, loại hình chỉ có ở trang chi tiết.
- Lương rút gọn (`formatSalary(job, { short: true })`): VND theo triệu ("20 – 30 triệu", "Từ 15 triệu", "Đến 20 triệu", "15,5 – 20 triệu");
  tiền tệ khác ghi đủ ("2.000 – 3.000 USD"); không có lương: "Thỏa thuận".
- Bộ lọc nằm trên URL (`?province_code=01&skills=python,sql&page=2`) để chia sẻ link và dùng nút Back; đổi bộ lọc thì về trang 1.
  `currency` chỉ gửi kèm `salary_min`.
- Ô từ khóa (chức danh, mô tả, yêu cầu) là bản nháp như hai ô còn lại, gửi `q` khi bấm [Tìm việc] hoặc Enter; có `q` thì mặc định xếp theo độ liên quan (Full-text Search ở Job Service).

Không có kết quả: `EmptyState` "Không tìm thấy việc làm phù hợp". Ứng viên đã đăng nhập: ghi sự kiện `CLICK` khi bấm thẻ (`POST /api/recommendations/events`).

Ứng viên có thêm nút chuyển [Tất cả việc làm | Gợi ý cho bạn] ngay dưới khối tìm kiếm, trên dải công ty (điện thoại: chữ nhỏ,
trải hết bề ngang). "Gợi ý cho bạn" (`?view=recommended`) thay hàng
nút lọc và lưới kết quả bằng việc làm gợi ý (`GET /api/recommendations?limit=12`): câu giải thích theo `strategy`, thẻ kèm lý do,
nút [Làm mới]; bấm thẻ ghi `CLICK` với `source = recommendation`. Ở chế độ này trang không gọi `GET /api/jobs` cho danh sách
bị ẩn. Bấm [Tìm việc] hoặc chọn lại "Tất cả việc làm" thì về danh sách.

## Chi tiết tin (`/jobs/:id`)

```
← Danh sách việc làm
┌─ khối tóm tắt ───────────────────────────────┐ ┌─ thẻ công ty ─────────────┐
│ Backend Developer                            │ │ [Logo] Công ty ABC        │
│ Công ty ABC                                  │ │        3 tin đang tuyển   │
│ (💵) Mức lương    (📍) Địa điểm  (📅) Hạn nộp │ │ [      Xem công ty      ] │
│ 15.000.000 – ...  Hà Nội       Còn 12 ngày   │ └───────────────────────────┘
│ [              Nộp hồ sơ                   ] │ ┌─ Thông tin chung ─────────┐
└──────────────────────────────────────────────┘ │ Hình thức        Kết hợp  │
┌──────────────────────────────────────────────┐ │ Loại hình  Toàn thời gian │
│ ▌Mô tả công việc   ...                       │ │ Ngày đăng      01/12/2026 │
│ ▌Yêu cầu           ...                       │ └───────────────────────────┘
│ ▌Kỹ năng  [Python] [SQL]                     │
└──────────────────────────────────────────────┘
```

- [Nộp hồ sơ] (B, component `ApplyButton`, nút lớn rộng hết khối qua prop `size`/`fullWidth`): chỉ ứng viên; khách bấm thì về
  `/login` rồi quay lại; nhà tuyển dụng không thấy nút. Đã nộp (`GET /api/applications/mine?job_id=`) thì hiện [Đã nộp hồ sơ].
  Mở `Modal`: chọn CV (upload qua `POST /api/applications/uploads`), thư giới thiệu, ô đồng ý chia sẻ email với nhà tuyển dụng, gửi `POST /api/applications`.
- Hạn nộp: "Còn N ngày", "Hạn nộp hôm nay", ngày dd/mm/yyyy nếu đã quá hạn, "Không giới hạn" nếu tin không có hạn.
- Tin `Closed` hoặc quá hạn (theo giờ Việt Nam) vẫn xem được, có thông báo trong khối tóm tắt và nút nộp hồ sơ bị khóa. Tin không có / `Draft`: "Không tìm thấy tin tuyển dụng".
- Thẻ công ty: tên/logo từ `GET /api/users/{employer_id}/company-profile` (lỗi thì dùng `company_name` sao chép trong tin);
  "N tin đang tuyển" từ `GET /api/jobs?employer_id=…&page_size=1` → `count` (lỗi thì ẩn dòng). Kỹ năng bấm được, về `/?skills=<slug>`.
- Màn hình hẹp: một cột (tóm tắt, nội dung, thẻ công ty, thông tin chung).
- Sự kiện `VIEW`/`CLICK`: chưa gửi vì Recommendation Service chưa có `POST /api/recommendations/events`.

## Hồ sơ công ty (`/companies/:id`)

```
┌──────────────────────────────────────────────────────────────┐
│ ░░░░░░░░░░░░░ ảnh bìa (gradient peacock) ░░░░░░░░░░░░░░░░░░░ │
│ [Logo]  Công ty ABC                                          │
│ (nổi)   https://abc.vn   3 việc làm đang tuyển               │
└──────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────┐
│ ▌Giới thiệu công ty                                          │
│ ...                                                          │
└──────────────────────────────────────────────────────────────┘
▌Việc làm đang tuyển (3)
[JobCard] [JobCard]
[JobCard]
              [‹] 1 2 [›]
```

- `:id` là Cognito sub của nhà tuyển dụng. Hồ sơ: `GET /api/users/{id}/company-profile` (404 → "Không tìm thấy công ty");
  tin: `GET /api/jobs?employer_id={id}` (chỉ tin đang tuyển, chưa quá hạn), lưới thẻ như trang danh sách.
- Website chỉ hiện khi là http(s), mở tab mới. Không có giới thiệu: "Công ty chưa có phần giới thiệu.".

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
