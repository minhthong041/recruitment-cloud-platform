import { LegalPage } from "../components/LegalPage.jsx";

// Quy định sử dụng; mỗi ý một câu ngắn, khớp cách hệ thống đang chạy.
const SECTIONS = [
  {
    title: "Phạm vi",
    items: [
      "JobStream là đồ án môn Điện toán đám mây, dùng cho mục đích học tập và trình diễn.",
      "Khi tạo tài khoản, bạn đồng ý với các quy định dưới đây.",
    ],
  },
  {
    title: "Tài khoản",
    items: [
      "Mỗi email đăng ký một tài khoản, chọn vai trò ứng viên hoặc nhà tuyển dụng ngay từ đầu.",
      "Bạn tự giữ mật khẩu và chịu trách nhiệm cho mọi thao tác từ tài khoản của mình.",
    ],
  },
  {
    title: "Với ứng viên",
    items: [
      "Thông tin hồ sơ và CV phải đúng sự thật, là của chính bạn.",
      "Mỗi tin tuyển dụng chỉ nộp hồ sơ một lần.",
    ],
  },
  {
    title: "Với nhà tuyển dụng",
    items: [
      "Tin đăng phải là vị trí có thật, ghi đúng mức lương, nơi làm và yêu cầu.",
      "Không thu bất kỳ khoản phí nào của ứng viên.",
      "Chỉ dùng hồ sơ nhận được cho việc tuyển dụng, không chia sẻ cho bên khác.",
    ],
  },
  {
    title: "Nội dung không được phép",
    items: [
      "Tin lừa đảo, đa cấp, nội dung phân biệt giới tính, tuổi, vùng miền hay tôn giáo.",
      "Nhóm có thể ẩn nội dung vi phạm và khóa tài khoản liên quan.",
    ],
  },
  {
    title: "Thay đổi",
    items: ["Quy định có thể được cập nhật; bản mới nhất luôn nằm trên trang này."],
  },
];

/** Trang Chính sách (/policy): quy định sử dụng JobStream. */
export default function PolicyPage() {
  return (
    <LegalPage
      title="Chính sách sử dụng"
      intro="Quy định ngắn gọn cho ứng viên và nhà tuyển dụng."
      updated="12/2026"
      sections={SECTIONS}
    />
  );
}
