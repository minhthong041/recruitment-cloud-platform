# Thiết kế lại giao diện tìm việc (màu Peacock, bố cục lưới)

Ngày: 09/12/2026 · Người quyết định: C (Thông) · Áp dụng sau khi merge PR 32 (việc 30 của A – Thủy)

## Ý định và lý do

PR 32 đã có trang danh sách việc làm, chi tiết việc và trang công ty, nhưng nhìn chưa đẹp: 5 ô lọc trên một hàng bị cắt chữ, thẻ việc nền màu và viền đậm khiến thẻ nào cũng như đang được chọn, nhãn rớt dòng, chữ phụ quá mờ, nút "Xem chi tiết" lặp lại ở mọi thẻ.

Mục tiêu: ứng viên mở web lần đầu thấy **chuyên nghiệp**, **tìm ra tin tuyển dụng ngay**, **thoải mái, không bị ngợp**. Tham khảo cảm giác của TopCV (lấy cảm hứng bố cục, không chép màu thương hiệu, logo hay hình ảnh của họ).

## Mục tiêu

1. Đổi màu chính của **cả web** sang xanh công (Peacock); mức lương dùng màu cam đất để nổi bật.
2. Trang danh sách việc làm (`/`, `HomePage`) dựng lại theo bố cục **C + C1** bên dưới.
3. Trang chi tiết việc (`/jobs/:id`) dựng lại theo **D1**.
4. Trang công ty (`/companies/:id`) dựng lại theo **E**.
5. Giữ nguyên mọi chức năng PR 32 đang có: lọc qua query string (F5/quay lại vẫn giữ bộ lọc), phân trang, nộp hồ sơ (`ApplyButton` của B), trạng thái tải/lỗi/rỗng.

## Không làm (non-goals)

- Không thêm API hay sửa backend. Tìm theo từ khóa tự do, sắp xếp theo lương/hạn nộp, "Lưu tin", trang danh sách công ty đều **chưa có API** → không làm, không hiện nút giả.
- Không đổi bố cục các trang ứng viên (B – Lưu) và nhà tuyển dụng (A – Thủy); các trang đó chỉ đổi màu do theme.
- Không đổi luồng đăng nhập/đăng ký (việc 29).

## Anti-goals (coi là thất bại dù chạy được)

- Giao diện dày đặc: nhiều viền, nhiều nền màu, nhiều nút cùng mức nổi.
- Nút hoặc lựa chọn bấm vào không làm gì (ví dụ lựa chọn sắp xếp bị khóa).
- Mã màu viết thẳng trong component thay vì lấy từ theme.
- Giao diện vỡ trên điện thoại.

## Ràng buộc

- React + Vite + **Mantine** (giữ thư viện hiện có), icon `@tabler/icons-react`, font Be Vietnam Pro.
- Gọi API qua `src/api/client.js`; ảnh qua `mediaUrl()` (`src/api/uploads.js`).
- API công khai liên quan (docs/openapi): `GET /api/jobs` (lọc `province_code`, `skills`, `work_model`, `employment_type`, `salary_min`, `currency`, `employer_id`, phân trang; chỉ sắp theo tin mới nhất), `GET /api/jobs/:id`, `GET /api/users/:id/company-profile` (tên, logo, website, giới thiệu).
- Mỗi thay đổi giữ test xanh; sửa test cũ theo giao diện mới; trang mới có test cho hành vi chính.
- Làm trên nhánh mới từ `main` **sau khi merge PR 32**; mở PR riêng, mời A (Thủy) và B (Lưu) review.

## Cách làm đã chọn

**Cách 1 – theme Mantine** (người dùng chọn). Khai báo bảng màu `peacock` 10 sắc độ làm `primaryColor` trong `src/theme.js`; dựng lại các trang bằng component Mantine. Mọi trang khác tự đổi màu theo theme.

Đã cân nhắc và loại:

- **CSS riêng (CSS Modules)** cho 3 trang: kiểm soát chi tiết hơn nhưng các trang khác vẫn màu chàm (trái quyết định đổi cả web) và có hai kiểu viết song song.
- **Đổi sang Tailwind/thư viện khác**: phải viết lại cả frontend.

## Thiết kế đã chốt (theo bản phác người dùng chọn)

### Theme (`src/theme.js`)

- Màu `peacock` (sắc độ 0→9): `#e7f6f9 #cdeaf0 #9fd5e1 #6dbfd1 #46acc3 #2d9fb9 #1a92ae #0e7c93 #056e84 #005f73`; `primaryColor: "peacock"`, `primaryShade: 7`.
- Màu lương: dùng `orange` có sẵn của Mantine — chữ `orange.9`, nền nhãn `orange.0` (*đề xuất của tôi; gần mẫu `#c2410c`/`#fff3eb` đã duyệt*).
- Nền trang xám rất nhạt (gần `#f6f9fa`) đặt ở vùng nội dung chung của `AppLayout`, nên **mọi trang** đổi nền (*đề xuất của tôi*, cho đồng bộ với quyết định đổi màu cả web; PR nhờ A, B kiểm tra trang của mình); thẻ nền trắng viền mảnh; giữ `defaultRadius: "md"`, font như cũ.

### Trang danh sách việc làm — bố cục C + C1

Thứ tự từ trên xuống:

1. **Khối tìm kiếm màu** (gradient peacock đậm → vừa, chữ trắng, bo góc lớn): tiêu đề "Tìm công việc phù hợp với bạn", dòng phụ "N việc làm đang tuyển" — N là **tổng số tin không lọc**, lấy `count` từ chính request 50 tin mới nhất mà dải công ty nổi bật đã gọi (*đề xuất của tôi*); lỗi thì ẩn dòng phụ. Bên trong một ô trắng gồm: chọn **kỹ năng** (nhiều lựa chọn, gõ để tìm; đây là ô tìm chính vì API chưa có tìm từ khóa), chọn **tỉnh/thành**, nút **"Tìm việc"**. Kỹ năng và tỉnh/thành trong khối này là bản nháp, **chỉ áp dụng khi bấm "Tìm việc" hoặc Enter** (*đề xuất của tôi*: có nút tìm thì nút phải có tác dụng); các nút lọc ở hàng C1 áp dụng ngay khi chọn. Khi query string đổi (quay lại, xóa lọc), bản nháp đồng bộ theo.
2. **Dải "Công ty đang tuyển nhiều"**: 3 công ty nằm ngang (logo, tên, "N việc làm"), bấm mở trang công ty. Lấy dữ liệu như `FeaturedCompanies` hiện tại (đếm trong 50 tin mới nhất); lỗi/không có thì ẩn cả dải.
3. **Hàng nút lọc** (C1): các nút tròn nhỏ "Hình thức ▾", "Loại hình ▾", "Lương từ ▾" mở danh sách/ô nhập ("Lương từ" giữ ô chọn tiền tệ như PR 32, mặc định VND; nút hiện "Từ 20 triệu" với VND, "Từ 2.000 USD" với tiền khác — *đề xuất của tôi*); nút đang lọc đổi màu nền peacock nhạt và hiện giá trị (ví dụ "Toàn thời gian ▾"); "Xóa lọc" khi có lọc. Bên phải: chữ "Xếp theo tin mới nhất" (*đề xuất của tôi: không hiện lựa chọn sắp xếp bị khóa*).
4. **Số kết quả**: "**8** việc làm phù hợp".
5. **Lưới thẻ việc làm 2 cột** (1 cột trên điện thoại). Thẻ: nền trắng, viền mảnh; rê chuột viền đổi màu peacock nhạt, bóng nhẹ, tên việc đổi màu peacock. Nội dung: logo công ty nhỏ (36–40px, ảnh hoặc chữ viết tắt), tên việc (đậm), tên công ty (xám, đọc rõ), một hàng nhãn: **lương (cam)**, tỉnh/thành, "Còn N ngày" / "Hạn nộp hôm nay". Dòng cuối thẻ: **tối đa 3 nhãn kỹ năng** màu xám nhỏ, thừa thì thêm nhãn "+N" (người dùng chọn giữ). Không hiện hình thức/loại hình/"Đăng X giờ trước" trên thẻ (xem ở trang chi tiết). Nhãn "Tin mới" (tin ≤ 3 ngày) nhỏ, đặt cạnh tên hoặc góc thẻ, không chen hàng riêng. Bấm cả thẻ mở chi tiết; **bỏ nút "Xem chi tiết"**.
6. Phân trang ở dưới như hiện tại.

Định dạng lương trên thẻ (*đề xuất của tôi*): VND rút gọn "20 – 30 triệu", "Từ 15 triệu", "Đến 20 triệu"; tiền tệ khác giữ đầy đủ như `formatSalary` hiện tại; không có lương → "Thỏa thuận".

### Trang chi tiết việc — D1

- Link "← Danh sách việc làm" (giữ bộ lọc khi quay lại nếu PR 32 đang làm vậy).
- Cột trái (khoảng 2/3):
  - **Khối tóm tắt**: tên việc lớn; 3 ô thông tin có icon tròn nền peacock nhạt — **Mức lương** (cam), **Địa điểm**, **Hạn nộp** ("Còn N ngày"); nút **"Ứng tuyển ngay"** lớn (dùng `ApplyButton` của B, giữ logic khóa khi hết hạn và chữ "Đăng nhập để nộp hồ sơ" khi là khách). Không có "Lưu tin".
  - **Khối nội dung**: các mục "Mô tả công việc", "Yêu cầu", "Kỹ năng" (nhãn), tiêu đề có vạch màu peacock bên trái.
- Cột phải (khoảng 1/3): **thẻ công ty** (logo, tên, "N tin đang tuyển" nếu có sẵn số liệu, nút "Xem công ty"); **thông tin chung** (hình thức, loại hình, ngày đăng).
- Điện thoại: một cột, khối tóm tắt trước.

### Trang công ty — E

- **Ảnh bìa**: dải gradient peacock phía trên; **logo** lớn nổi đè mép dưới dải, nền trắng viền trắng, bóng nhẹ.
- Cạnh logo: tên công ty, website (mở tab mới, giữ `safeHttpUrl`), "N việc làm đang tuyển".
- Khối "Giới thiệu công ty" (tiêu đề có vạch màu); trống thì "Công ty chưa có phần giới thiệu."
- "Việc làm đang tuyển (N)": dùng **đúng thẻ lưới** của trang danh sách.

### Thanh menu

- Menu khách: bỏ mục "Công ty" trong các bản phác (chưa có trang danh sách công ty). Giữ các mục hiện có của `AppLayout`, chỉ đổi màu theo theme.

## Để người làm tự quyết

- Chia component (ví dụ tách `JobFilters`, `SalaryText`, `SectionTitle`), tên file, khoảng cách/cỡ chữ cụ thể trong giới hạn "thoáng".
- Icon cụ thể cho các ô thông tin.
- Cách viết test, miễn là phủ: lọc cập nhật query string, thẻ mở chi tiết, lương hiển thị đúng định dạng, dải công ty ẩn khi lỗi, trang công ty hiện tin đang tuyển.

## Bản phác tham khảo

Các bản phác đã duyệt nằm ở `.superpowers/brainstorm/` (máy C, không commit): `layout-danh-sach-v2.html` (C), `bo-loc-c.html` (C1), `mau-peacock.html` (bản 3), `chi-tiet-viec.html` (D1), `trang-cong-ty.html` (E và dải công ty).
