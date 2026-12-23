import { Anchor, Badge, Group, Stack, Text } from "@mantine/core";
import { IconCalendarEvent, IconClock, IconMapPin, IconVideo } from "@tabler/icons-react";
import { apiGet } from "../api/client.js";
import { useApiData } from "../hooks/useApiData.js";
import { formatVnDateTime, safeHttpUrl } from "../utils/format.js";

// Giá trị đúng như enum InterviewStatus trong docs/openapi/application-service.yaml.
export const INTERVIEW_STATUSES = {
  Proposed: { label: "Chờ ứng viên xác nhận", color: "yellow" },
  Confirmed: { label: "Ứng viên đã xác nhận", color: "green" },
  Declined: { label: "Ứng viên từ chối lịch", color: "red" },
  Cancelled: { label: "Đã hủy", color: "gray" },
};
// Cùng trạng thái nhưng viết theo góc nhìn ứng viên.
const CANDIDATE_LABELS = {
  Proposed: "Chờ bạn xác nhận",
  Confirmed: "Đã xác nhận tham gia",
  Declined: "Bạn đã từ chối lịch",
};

export const INTERVIEW_MODES = { Online: "Trực tuyến", Onsite: "Tại văn phòng" };

/** Lịch còn hiệu lực (chưa hủy): đổi hoặc hủy được. */
export const isActiveInterview = (interview) => Boolean(interview) && interview.status !== "Cancelled";

/**
 * Lịch phỏng vấn hiện tại của hồ sơ. Chưa từng có lịch (404) → `data = null`, không coi là lỗi.
 * Trả giống useApiData: { data, error, loading, reload, setData }.
 */
export function useInterview(applicationId) {
  return useApiData(
    (signal) =>
      apiGet(`/api/applications/${applicationId}/interview`, { signal }).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      }),
    [applicationId],
  );
}

export function InterviewStatusBadge({ status, candidate = false }) {
  const { label: employerLabel, color } = INTERVIEW_STATUSES[status] ?? { label: status, color: "gray" };
  const label = (candidate && CANDIDATE_LABELS[status]) || employerLabel;
  return (
    <Badge color={color} variant="light">
      {label}
    </Badge>
  );
}

/** Nội dung một lịch phỏng vấn; giờ luôn hiển thị theo giờ Việt Nam. */
export function InterviewDetails({ interview, candidate = false }) {
  const cancelled = interview.status === "Cancelled";
  const link = interview.mode === "Online" ? safeHttpUrl(interview.location) : null;
  return (
    <Stack gap={6} c={cancelled ? "dimmed" : undefined}>
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
        <Group gap={6} wrap="nowrap">
          <IconCalendarEvent size={16} />
          <Text size="sm" fw={600} td={cancelled ? "line-through" : undefined}>
            {formatVnDateTime(interview.scheduled_at)} (giờ VN)
          </Text>
        </Group>
        <InterviewStatusBadge status={interview.status} candidate={candidate} />
      </Group>
      <Group gap={6} wrap="nowrap">
        <IconClock size={16} />
        <Text size="sm">{interview.duration_minutes} phút</Text>
      </Group>
      <Group gap={6} wrap="nowrap" align="flex-start">
        {interview.mode === "Online" ? <IconVideo size={16} /> : <IconMapPin size={16} />}
        <Text size="sm" style={{ wordBreak: "break-word" }}>
          {INTERVIEW_MODES[interview.mode] ?? interview.mode}:{" "}
          {link ? (
            <Anchor href={link} target="_blank" rel="noopener noreferrer" size="sm">
              {interview.location}
            </Anchor>
          ) : (
            interview.location
          )}
        </Text>
      </Group>
      {interview.note && (
        <Text size="sm" style={{ whiteSpace: "pre-line" }}>
          <Text span fw={500}>
            Dặn dò:{" "}
          </Text>
          {interview.note}
        </Text>
      )}
      {interview.candidate_note && (
        <Text size="sm" style={{ whiteSpace: "pre-line" }}>
          <Text span fw={500}>
            {candidate ? "Lời nhắn của bạn" : "Lời nhắn của ứng viên"}:{" "}
          </Text>
          {interview.candidate_note}
        </Text>
      )}
    </Stack>
  );
}
