import { useParams } from "react-router";
import { PlaceholderPage } from "../../components/PlaceholderPage.jsx";

/** Dùng chung cho /employer/jobs/new và /employer/jobs/:id/edit. */
export default function JobFormPage() {
  const { id } = useParams();
  return (
    <PlaceholderPage
      title={id ? "Sửa tin tuyển dụng" : "Đăng tin mới"}
      description="Tiêu đề, mô tả, yêu cầu, mức lương, kỹ năng, địa điểm và hạn nộp."
      owner="A – Thủy"
    />
  );
}
