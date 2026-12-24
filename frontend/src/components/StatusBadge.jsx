import { Badge } from "@mantine/core";

// Giá trị đúng như enum trong docs/openapi (application-service, job-service).
const STATUSES = {
  Pending: { label: "Chờ xem", color: "yellow" },
  Reviewed: { label: "Đã xem", color: "blue" },
  Interviewing: { label: "Phỏng vấn", color: "violet" },
  Approved: { label: "Đã duyệt", color: "green" },
  Rejected: { label: "Từ chối", color: "red" },
  PendingJob: { label: "Chờ duyệt", color: "orange" },
  Draft: { label: "Nháp", color: "gray" },
  Open: { label: "Đang tuyển", color: "indigo" },
  Removed: { label: "Đã gỡ", color: "red" },
  Closed: { label: "Đã đóng", color: "dark" },
};

export function StatusBadge({ status, job = false }) {
  const { label, color } = STATUSES[job && status === "Pending" ? "PendingJob" : status] ?? { label: status, color: "gray" };
  return (
    <Badge color={color} variant="light">
      {label}
    </Badge>
  );
}
