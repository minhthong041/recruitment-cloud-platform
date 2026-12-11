"""Dữ liệu mẫu cho demo và load test (lệnh `seed_demo_users`).

EMPLOYERS phải giữ cùng id và tên công ty với job-service (jobs/demo_data.py): tin mẫu bên đó do
đúng các id này đăng, còn hồ sơ công ty hiển thị ở đây. Test của mỗi service ghim giá trị này.
Kỹ năng khai theo slug; id thật lấy từ Job Service lúc chạy lệnh (database-per-service).
"""

EMPLOYERS = [
    {
        "id": "5eed0000-0000-4000-8000-0000000000e1",
        "email": "tuyendung@hoasen.example.vn",
        "company_name": "Công ty TNHH Phần mềm Hoa Sen",
        "website": "https://hoasen.example.vn",
        "description": (
            "Hoa Sen làm phần mềm quản lý bán hàng và kế toán cho doanh "
            "nghiệp vừa và nhỏ.\n\nPhúc lợi: lương tháng 13, bảo hiểm đầy "
            "đủ, làm việc linh hoạt."
        ),
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e2",
        "email": "hr@vanxuan.example.vn",
        "company_name": "Công ty CP Công nghệ Vạn Xuân",
        "website": "https://vanxuan.example.vn",
        "description": (
            "Vạn Xuân xây dựng nền tảng dữ liệu và ứng dụng học máy cho ngân hàng, bán lẻ."
        ),
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e3",
        "email": "nhansu@daiphat.example.vn",
        "company_name": "Công ty CP Thương mại Đại Phát",
        "website": "https://daiphat.example.vn",
        "description": "Đại Phát phân phối hàng tiêu dùng và thiết bị văn phòng tại miền Bắc.",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e4",
        "email": "tuyendung@songxanh.example.vn",
        "company_name": "Công ty TNHH Truyền thông Sóng Xanh",
        "website": "https://songxanh.example.vn",
        "description": (
            "Sóng Xanh là agency truyền thông số phục vụ các nhãn hàng tiêu dùng miền Trung."
        ),
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e5",
        "email": "hr@antam.example.vn",
        "company_name": "Công ty CP Kiểm toán và Tư vấn An Tâm",
        "website": "https://antam.example.vn",
        "description": (
            "An Tâm cung cấp dịch vụ kiểm toán, kế toán thuế và tư vấn nhân sự cho doanh nghiệp."
        ),
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e6",
        "email": "tuyendung@truonggiang.example.vn",
        "company_name": "Công ty CP Cơ khí và Vận tải Trường Giang",
        "website": "https://truonggiang.example.vn",
        "description": (
            "Trường Giang gia công cơ khí chính xác và vận tải đường bộ, kho bãi khu vực Hải Phòng."
        ),
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e7",
        "email": "tuyendung@ngoclan.example.vn",
        "company_name": "Tập đoàn Khách sạn Ngọc Lan",
        "website": "https://ngoclan.example.vn",
        "description": "Ngọc Lan vận hành chuỗi khách sạn và nhà hàng tại Nha Trang và Cam Ranh.",
    },
]

# skills: (slug, số năm kinh nghiệm); address: (mã tỉnh, địa chỉ chi tiết);
# experiences: (công ty, chức danh, bắt đầu, kết thúc hoặc None, mô tả)
CANDIDATES = [
    {
        "id": "5eed0000-0000-4000-8000-0000000000c1",
        "email": "an.nguyen@candidate.example.vn",
        "full_name": "Nguyễn Văn An",
        "phone_number": "0900000001",
        "experience_years": 3,
        "bio": "Lập trình viên backend, thích xây dựng API gọn và có test.",
        "skills": [("python", 3), ("django", 3), ("postgresql", 2), ("docker", 1)],
        "address": ("79", "12 Nguyễn Huệ"),
        "experiences": [
            (
                "Công ty Giải pháp Số",
                "Lập trình viên Python",
                "2023-03-01",
                None,
                "Phát triển API.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c2",
        "email": "binh.tran@candidate.example.vn",
        "full_name": "Trần Thị Bình",
        "phone_number": "0900000002",
        "experience_years": 2,
        "bio": "Frontend developer, quan tâm trải nghiệm người dùng.",
        "skills": [("react", 2), ("javascript", 2), ("html-css", 2), ("ui-ux", 1)],
        "address": ("01", "45 Lê Duẩn"),
        "experiences": [
            ("Studio Mây", "Frontend Developer", "2024-02-01", None, "Làm giao diện web."),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c3",
        "email": "cuong.le@candidate.example.vn",
        "full_name": "Lê Quốc Cường",
        "phone_number": "0900000003",
        "experience_years": 4,
        "bio": "Bán hàng B2B nhiều năm, quen đàm phán hợp đồng dài hạn.",
        "skills": [("sales-b2b", 4), ("negotiation", 3), ("crm", 2), ("english", 2)],
        "address": ("01", "8 Trần Duy Hưng"),
        "experiences": [
            (
                "Công ty Thiết bị Minh Phát",
                "Nhân viên kinh doanh",
                "2022-06-01",
                None,
                "Phụ trách 30 khách hàng.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c4",
        "email": "dung.pham@candidate.example.vn",
        "full_name": "Phạm Thùy Dung",
        "phone_number": "0900000004",
        "experience_years": 3,
        "bio": "Marketing tổng hợp, mạnh về nội dung và quảng cáo trả phí.",
        "skills": [
            ("digital-marketing", 3),
            ("content-writing", 3),
            ("seo", 2),
            ("facebook-ads", 2),
        ],
        "address": ("48", "21 Bạch Đằng"),
        "experiences": [
            (
                "Agency Nắng Mới",
                "Chuyên viên marketing",
                "2023-01-01",
                None,
                "Chạy chiến dịch đa kênh.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c5",
        "email": "em.hoang@candidate.example.vn",
        "full_name": "Hoàng Minh Em",
        "phone_number": "0900000005",
        "experience_years": 5,
        "bio": "Kế toán tổng hợp, quen làm việc với quyết toán thuế cuối năm.",
        "skills": [("accounting", 5), ("tax", 4), ("misa", 4), ("excel", 4)],
        "address": ("79", "150 Điện Biên Phủ"),
        "experiences": [
            (
                "Công ty CP Thực phẩm Việt",
                "Kế toán tổng hợp",
                "2020-04-01",
                None,
                "Lập báo cáo tài chính.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c6",
        "email": "giang.vu@candidate.example.vn",
        "full_name": "Vũ Hương Giang",
        "phone_number": "0900000006",
        "experience_years": 2,
        "bio": "Nhân sự thiên về tuyển dụng và đào tạo hội nhập.",
        "skills": [("recruitment", 2), ("training-development", 1), ("communication", 2)],
        "address": ("79", "33 Hai Bà Trưng"),
        "experiences": [
            (
                "Công ty Dệt may Tân Tiến",
                "Chuyên viên tuyển dụng",
                "2024-05-01",
                None,
                "Tuyển công nhân và văn phòng.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c7",
        "email": "hieu.dang@candidate.example.vn",
        "full_name": "Đặng Trung Hiếu",
        "phone_number": "0900000007",
        "experience_years": 6,
        "bio": "Kỹ sư cơ khí, thiết kế chi tiết và giám sát gia công CNC.",
        "skills": [("autocad", 6), ("solidworks", 5), ("cnc", 3), ("quality-control", 3)],
        "address": ("31", "27 Lạch Tray"),
        "experiences": [
            (
                "Nhà máy Cơ khí Hải Âu",
                "Kỹ sư thiết kế",
                "2019-08-01",
                None,
                "Thiết kế khuôn và đồ gá.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c8",
        "email": "lan.bui@candidate.example.vn",
        "full_name": "Bùi Ngọc Lan",
        "phone_number": "0900000008",
        "experience_years": 4,
        "bio": "Logistics và xuất nhập khẩu, đã làm thủ tục hải quan cảng Hải Phòng.",
        "skills": [
            ("logistics", 4),
            ("customs-procedures", 4),
            ("import-export", 4),
            ("english", 3),
        ],
        "address": ("31", "9 Điện Biên Phủ"),
        "experiences": [
            (
                "Công ty Giao nhận Biển Đông",
                "Nhân viên chứng từ",
                "2022-02-01",
                None,
                "Làm bộ chứng từ xuất nhập.",
            ),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000c9",
        "email": "minh.ngo@candidate.example.vn",
        "full_name": "Ngô Quang Minh",
        "phone_number": "0900000009",
        "experience_years": 3,
        "bio": "Lễ tân khách sạn, nói được tiếng Anh và tiếng Hàn giao tiếp.",
        "skills": [("front-desk", 3), ("english", 3), ("korean", 2), ("customer-care", 3)],
        "address": ("56", "5 Trần Phú"),
        "experiences": [
            ("Khách sạn Biển Xanh", "Lễ tân", "2023-04-01", None, "Đón tiếp khách quốc tế."),
        ],
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000ca",
        "email": "oanh.dinh@candidate.example.vn",
        "full_name": "Đinh Kim Oanh",
        "phone_number": "0900000010",
        "experience_years": 1,
        "bio": "Mới ra trường, đang tìm vị trí pha chế hoặc barista.",
        "skills": [("barista", 1), ("bartending", 1)],
        "address": ("92", "70 Nguyễn Văn Cừ"),
        "experiences": [],
    },
]
