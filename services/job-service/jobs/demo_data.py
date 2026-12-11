"""Dữ liệu mẫu cho demo và load test (lệnh `seed_demo_jobs`).

Nhà tuyển dụng dùng id cố định để user-service (lệnh `seed_demo_users`) tạo đúng cùng tài khoản mà
không phải đọc database của nhau. Hai danh sách EMPLOYERS ở hai service phải giữ cùng id và tên;
test của mỗi service ghim giá trị này để lệch thì CI báo.

Mỗi tin: (tiêu đề, kỹ năng theo slug, lương tối thiểu, lương tối đa tính bằng triệu VND,
hình thức làm việc, loại hợp đồng). Lương None nghĩa là thỏa thuận (không ghi lương).
"""

from jobs.models import EmploymentType

FT = EmploymentType.FULL_TIME
PT = EmploymentType.PART_TIME
IN = EmploymentType.INTERNSHIP

EMPLOYERS = [
    {
        "id": "5eed0000-0000-4000-8000-0000000000e1",
        "company_name": "Công ty TNHH Phần mềm Hoa Sen",
        "province_code": "79",
        "sector": "it",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e2",
        "company_name": "Công ty CP Công nghệ Vạn Xuân",
        "province_code": "01",
        "sector": "it",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e3",
        "company_name": "Công ty CP Thương mại Đại Phát",
        "province_code": "01",
        "sector": "business",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e4",
        "company_name": "Công ty TNHH Truyền thông Sóng Xanh",
        "province_code": "48",
        "sector": "marketing",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e5",
        "company_name": "Công ty CP Kiểm toán và Tư vấn An Tâm",
        "province_code": "79",
        "sector": "finance_hr",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e6",
        "company_name": "Công ty CP Cơ khí và Vận tải Trường Giang",
        "province_code": "31",
        "sector": "mechanical_logistics",
    },
    {
        "id": "5eed0000-0000-4000-8000-0000000000e7",
        "company_name": "Tập đoàn Khách sạn Ngọc Lan",
        "province_code": "56",
        "sector": "hospitality",
    },
]

# Văn bản mô tả chung theo ngành; tiêu đề tin chèn vào {title}.
SECTOR_TEXT = {
    "it": (
        "{company} cần tuyển vị trí {title} tham gia phát triển sản phẩm phần mềm cho khách hàng "
        "trong và ngoài nước. Làm việc theo Scrum, review code chéo, có CI/CD.",
        "Tối thiểu 1 năm kinh nghiệm ở vị trí tương đương hoặc sinh viên năm cuối. "
        "Đọc hiểu tài liệu tiếng Anh, tư duy giải quyết vấn đề, làm việc nhóm tốt.",
    ),
    "business": (
        "{company} tuyển {title} phụ trách mở rộng khách hàng và chăm sóc đối tác hiện có. "
        "Được đào tạo sản phẩm, có hỗ trợ đi gặp khách và chế độ hoa hồng theo doanh số.",
        "Giao tiếp tốt, chịu được áp lực chỉ tiêu, ưu tiên đã có kinh nghiệm bán hàng. "
        "Có laptop và xe máy riêng để đi gặp khách.",
    ),
    "marketing": (
        "{company} cần {title} lập kế hoạch và triển khai chiến dịch cho các nhãn hàng tiêu dùng. "
        "Phối hợp với đội sáng tạo, báo cáo hiệu quả hằng tuần.",
        "Có tư duy số liệu, viết tốt, theo kịp xu hướng mạng xã hội. "
        "Ưu tiên ứng viên có portfolio hoặc chiến dịch đã chạy thực tế.",
    ),
    "finance_hr": (
        "{company} tuyển {title} làm việc với bộ chứng từ, báo cáo và hồ sơ nhân sự của nhiều "
        "doanh nghiệp khách hàng. Được hướng dẫn quy trình và chuẩn mực nội bộ.",
        "Tốt nghiệp chuyên ngành phù hợp, cẩn thận, trung thực, thành thạo Excel. "
        "Nắm quy định hiện hành liên quan đến vị trí ứng tuyển.",
    ),
    "mechanical_logistics": (
        "{company} cần {title} làm việc tại nhà máy và kho bãi, phối hợp với đội điều phối để "
        "giao hàng đúng hẹn. Có bảo hộ lao động và xe đưa đón tuyến nội thành.",
        "Sức khỏe tốt, chịu được môi trường xưởng hoặc kho, tuân thủ quy định an toàn. "
        "Ưu tiên đã có kinh nghiệm thực tế hoặc chứng chỉ nghề.",
    ),
    "hospitality": (
        "{company} tuyển {title} cho hệ thống khách sạn và nhà hàng ven biển. Làm việc theo ca, "
        "có ăn ca, đồng phục và đào tạo nghiệp vụ khi vào làm.",
        "Thái độ phục vụ tốt, nhanh nhẹn, sẵn sàng làm ca và cuối tuần. "
        "Giao tiếp được tiếng Anh cơ bản là một lợi thế.",
    ),
}

# employer index (theo thứ tự EMPLOYERS) -> danh sách tin
JOBS = {
    0: [
        (
            "Lập trình viên Python (Django)",
            ["python", "django", "postgresql"],
            18,
            30,
            "hybrid",
            FT,
        ),
        (
            "Lập trình viên Frontend React",
            ["react", "javascript", "html-css"],
            15,
            28,
            "hybrid",
            FT,
        ),
        ("Kỹ sư DevOps", ["aws", "docker", "terraform", "ci-cd"], 25, 45, "remote", FT),
        ("Kỹ sư kiểm thử phần mềm", ["testing", "sql"], 12, 22, "onsite", FT),
        ("Lập trình viên Java Spring Boot", ["java", "spring-boot", "mysql"], 20, 35, "onsite", FT),
        ("Thực tập sinh lập trình web", ["javascript", "git"], 4, 6, "onsite", IN),
        ("Lập trình viên di động Flutter", ["flutter", "git"], 16, 30, "hybrid", FT),
    ],
    1: [
        ("Kỹ sư dữ liệu", ["python", "sql", "data-analysis"], 22, 40, "hybrid", FT),
        ("Chuyên viên phân tích dữ liệu", ["sql", "excel", "data-analysis"], 14, 25, "onsite", FT),
        ("Lập trình viên Node.js", ["nodejs", "typescript", "mongodb"], 18, 32, "remote", FT),
        ("Kỹ sư học máy", ["python", "machine-learning"], 28, 50, "hybrid", FT),
        ("Chuyên viên thiết kế UI/UX", ["ui-ux", "graphic-design"], 14, 26, "onsite", FT),
        ("Quản lý dự án phần mềm", ["project-management", "english"], 30, 55, "onsite", FT),
        ("Lập trình viên PHP Laravel", ["php", "laravel", "mysql"], 13, 24, "onsite", FT),
    ],
    2: [
        ("Nhân viên kinh doanh B2B", ["sales-b2b", "negotiation"], 10, 25, "onsite", FT),
        (
            "Chuyên viên chăm sóc khách hàng",
            ["customer-care", "communication"],
            9,
            14,
            "onsite",
            FT,
        ),
        (
            "Quản lý khách hàng chủ chốt",
            ["key-account", "negotiation", "crm"],
            25,
            45,
            "onsite",
            FT,
        ),
        ("Nhân viên bán hàng cửa hàng", ["sales-retail", "communication"], 8, 12, "onsite", PT),
        ("Chuyên viên nghiên cứu thị trường", ["market-research", "excel"], 12, 20, "hybrid", FT),
        (
            "Nhân viên kinh doanh xuất khẩu",
            ["sales-b2b", "english", "import-export"],
            14,
            28,
            "onsite",
            FT,
        ),
        ("Trợ lý kinh doanh", ["crm", "excel"], 9, 13, "onsite", FT),
    ],
    3: [
        (
            "Chuyên viên Digital Marketing",
            ["digital-marketing", "google-ads", "seo"],
            12,
            22,
            "hybrid",
            FT,
        ),
        ("Biên tập viên nội dung", ["content-writing", "seo"], 10, 16, "remote", FT),
        ("Chuyên viên quảng cáo Facebook", ["facebook-ads", "social-media"], 11, 20, "onsite", FT),
        ("Nhà thiết kế đồ họa", ["graphic-design", "brand-management"], 12, 22, "onsite", FT),
        ("Biên tập viên dựng video", ["video-editing", "social-media"], 10, 18, "onsite", FT),
        (
            "Chuyên viên tổ chức sự kiện",
            ["event-management", "communication"],
            11,
            18,
            "onsite",
            FT,
        ),
        ("Thực tập sinh marketing", ["social-media", "content-writing"], 3, 5, "onsite", IN),
    ],
    4: [
        ("Kế toán tổng hợp", ["accounting", "misa", "financial-reporting"], 14, 22, "onsite", FT),
        ("Kế toán thuế", ["tax", "accounting", "excel"], 12, 20, "onsite", FT),
        ("Kiểm toán viên", ["auditing", "excel", "english"], 13, 24, "onsite", FT),
        ("Chuyên viên tuyển dụng", ["recruitment", "communication"], 12, 20, "hybrid", FT),
        (
            "Chuyên viên đào tạo nội bộ",
            ["training-development", "communication"],
            13,
            22,
            "onsite",
            FT,
        ),
        (
            "Chuyên viên lương và chế độ phúc lợi",
            ["payroll", "compensation-benefits", "labor-law"],
            13,
            21,
            "onsite",
            FT,
        ),
        ("Kế toán kho", ["accounting", "warehouse-management"], 10, 15, "onsite", FT),
        ("Trợ lý nhân sự thực tập", ["recruitment", "excel"], 3, 5, "onsite", IN),
    ],
    5: [
        ("Kỹ sư cơ khí thiết kế", ["autocad", "solidworks"], 15, 28, "onsite", FT),
        ("Thợ vận hành máy CNC", ["cnc", "quality-control"], 10, 18, "onsite", FT),
        ("Thợ hàn", ["welding"], 9, 16, "onsite", FT),
        ("Kỹ thuật viên bảo trì", ["maintenance", "plc"], 11, 19, "onsite", FT),
        ("Nhân viên điều phối vận tải", ["transportation", "logistics"], 11, 18, "onsite", FT),
        (
            "Nhân viên quản lý kho",
            ["warehouse-management", "supply-chain", "excel"],
            10,
            16,
            "onsite",
            FT,
        ),
        (
            "Nhân viên thủ tục hải quan",
            ["customs-procedures", "import-export"],
            12,
            20,
            "onsite",
            FT,
        ),
        (
            "Chuyên viên chuỗi cung ứng",
            ["supply-chain", "logistics", "english"],
            18,
            32,
            "hybrid",
            FT,
        ),
    ],
    6: [
        ("Đầu bếp chính", ["cooking", "food-safety"], 18, 35, "onsite", FT),
        ("Nhân viên pha chế", ["bartending", "communication"], 8, 13, "onsite", FT),
        ("Barista", ["barista", "customer-care"], 8, 12, "onsite", PT),
        ("Lễ tân khách sạn", ["front-desk", "english"], 9, 15, "onsite", FT),
        ("Nhân viên buồng phòng", ["housekeeping"], 7, 11, "onsite", FT),
        (
            "Quản lý nhà hàng",
            ["hotel-management", "food-safety", "communication"],
            20,
            35,
            "onsite",
            FT,
        ),
        ("Nhân viên phục vụ nhà hàng", ["customer-care", "communication"], 7, 10, "onsite", PT),
        ("Lễ tân tiếng Hàn", ["front-desk", "korean"], 11, 18, "onsite", FT),
    ],
}


def build_description(employer, title):
    description, requirements = SECTOR_TEXT[employer["sector"]]
    values = {"company": employer["company_name"], "title": title}
    return description.format(**values), requirements.format(**values)
