import { Group } from "@mantine/core";
import { useParams } from "react-router";
import { ApplyButton } from "../components/ApplyButton.jsx";
import { PlaceholderPage } from "../components/PlaceholderPage.jsx";

export default function JobDetailPage() {
  const { id } = useParams();
  return (
    <>
      <PlaceholderPage
        title="Chi tiết tin tuyển dụng"
        description="Mô tả công việc, yêu cầu, thông tin công ty và nút nộp hồ sơ."
        owner="A – Thủy (nộp hồ sơ: B – Lưu)"
      />
      {/* Nút nộp hồ sơ (B). Khi làm nội dung tin (A): đặt vào `actions` của PageHeader và truyền
          disabled={job.status !== "Open" || hết hạn} để khóa nút khi tin không còn nhận hồ sơ. */}
      <Group mt="md">
        <ApplyButton jobId={id} />
      </Group>
    </>
  );
}
