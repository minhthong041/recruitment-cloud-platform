import { LegalPage } from "../components/LegalPage.jsx";

// Khớp cách hệ thống xử lý dữ liệu: docs/openapi/user-service.yaml, application-service.yaml,
// docs/db/notification-db.md (TTL 90 ngày), docs/db/recommendation-db.md (TTL 180 ngày), module storage Terraform.
const SECTIONS = [
  {
    title: "Dữ liệu chúng tôi lưu",
    items: [
      "Tài khoản: email và vai trò. Mật khẩu do Amazon Cognito quản lý, nhóm không lưu và không xem được.",
      "Hồ sơ ứng viên: họ tên, số điện thoại, kỹ năng, kinh nghiệm, địa chỉ, ảnh đại diện và CV bạn tải lên.",
      "Hồ sơ công ty: tên, website, giới thiệu và logo.",
      "Hoạt động: tin bạn xem, bấm và nộp hồ sơ, dùng để gợi ý việc làm.",
    ],
  },
  {
    title: "Mục đích sử dụng",
    items: [
      "Hiển thị hồ sơ, xử lý đơn ứng tuyển và gửi thông báo, email khi hồ sơ được duyệt hoặc từ chối.",
      "Gợi ý việc làm hợp với kỹ năng và các tin bạn quan tâm.",
    ],
  },
  {
    title: "Ai thấy thông tin của bạn",
    items: [
      "Nhà tuyển dụng xem được họ tên, ảnh đại diện, kỹ năng, kinh nghiệm và giới thiệu trong hồ sơ ứng viên.",
      "Email và CV chỉ gửi tới nhà tuyển dụng của tin bạn đã nộp.",
      "Số điện thoại không chia sẻ với nhà tuyển dụng.",
    ],
  },
  {
    title: "Cách bảo vệ dữ liệu",
    items: [
      "Mọi kết nối đi qua HTTPS.",
      "CV nằm trong kho lưu trữ riêng tư được mã hóa; link tải chỉ dùng được trong 5 phút.",
      "Hồ sơ, đơn ứng tuyển và thông báo chỉ đọc được qua API có kiểm tra đăng nhập và vai trò.",
      "Ảnh đại diện và logo công ty là ảnh công khai: ai có đường link đều xem được.",
    ],
  },
  {
    title: "Thời gian lưu",
    items: [
      "Thông báo tự xóa sau 90 ngày, dữ liệu hoạt động tự xóa sau 180 ngày.",
      "Hồ sơ và đơn ứng tuyển được giữ tới khi bạn yêu cầu xóa.",
    ],
  },
  {
    title: "Quyền của bạn",
    items: [
      "Xem và sửa hồ sơ bất cứ lúc nào trong trang Hồ sơ của tôi.",
      "Muốn xóa tài khoản hoặc dữ liệu, gửi email cho nhóm theo địa chỉ bên dưới.",
    ],
  },
];

/** Trang Bảo mật (/privacy): dữ liệu nào được lưu, ai xem được, bảo vệ thế nào. */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Chính sách bảo mật"
      intro="Dữ liệu nào được lưu, ai xem được và được bảo vệ ra sao."
      updated="12/2026"
      sections={SECTIONS}
    />
  );
}
