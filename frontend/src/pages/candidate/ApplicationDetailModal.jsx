import { Anchor, Button, Card, Divider, Group, Modal, Stack, Text, Textarea, Timeline } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFileTypePdf } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { apiGet, apiPost } from "../../api/client.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { InterviewDetails, useInterview } from "../../components/InterviewCard.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDateTime } from "../../utils/format.js";

/** Mở CV bằng Pre-signed GET (sống 5 phút) ở tab mới. */
export function useOpenCv() {
  const [opening, setOpening] = useState(false);
  async function openCv(applicationId) {
    // Mở tab trước khi await để trình duyệt không chặn popup, rồi gán URL khi có.
    const tab = window.open("", "_blank");
    // Trang mới (S3) không được truy cập ngược về trang này qua window.opener.
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const { url } = await apiGet(`/api/applications/${applicationId}/cv`);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      notifications.show({ color: "red", message: error.message });
    } finally {
      setOpening(false);
    }
  }
  return { opening, openCv };
}

export const CANDIDATE_NOTE_MAX_LENGTH = 1000;

/** Lịch phỏng vấn của hồ sơ; ứng viên xác nhận hoặc từ chối khi lịch đang chờ (Proposed). */
function CandidateInterview({ applicationId, closed }) {
  const { data: interview, error, loading, reload, setData } = useInterview(applicationId);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(null);
  const [sending, setSending] = useState(null);

  if (loading) return <LoadingState />;
  // Lỗi tải lịch không che phần còn lại của hồ sơ; chưa có lịch thì không hiện gì.
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!interview) return null;

  async function respond(accept) {
    setSending(accept ? "accept" : "decline");
    setNoteError(null);
    try {
      const saved = await apiPost(`/api/applications/${applicationId}/interview/response`, {
        accept,
        // Lời nhắn chỉ đi kèm khi từ chối; xác nhận thì không gửi.
        candidate_note: accept ? null : note.trim() || null,
      });
      notifications.show({
        color: "green",
        message: accept ? "Đã xác nhận lịch phỏng vấn." : "Đã báo nhà tuyển dụng bạn không tham gia được lịch này.",
      });
      setDeclining(false);
      setNote("");
      setData(saved);
    } catch (err) {
      if (err.fieldErrors?.candidate_note) {
        setNoteError(err.fieldErrors.candidate_note);
      } else {
        notifications.show({ color: "red", message: err.message });
        // 409/404: lịch đã bị đổi/hủy ở nơi khác → tải lại để thấy lịch mới.
        if (err.status === 409 || err.status === 404) reload();
      }
    } finally {
      setSending(null);
    }
  }

  const pending = interview.status === "Proposed" && !closed;
  // Lịch đã qua giờ thì API trả 409 khi trả lời → ẩn nút, chờ nhà tuyển dụng đổi lịch.
  const expired = pending && new Date(interview.scheduled_at).getTime() <= Date.now();
  const canRespond = pending && !expired;
  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Text fw={600} size="sm">
          Lịch phỏng vấn
        </Text>
        <InterviewDetails interview={interview} candidate closed={closed} />
        {canRespond && !declining && (
          <Group gap="xs">
            <Button color="green" onClick={() => respond(true)} loading={sending === "accept"}>
              Xác nhận tham gia
            </Button>
            <Button variant="default" onClick={() => setDeclining(true)} disabled={sending !== null}>
              Không tham gia được
            </Button>
          </Group>
        )}
        {canRespond && declining && (
          <Stack gap="xs">
            <Textarea
              label="Lời nhắn cho nhà tuyển dụng"
              description="Nên ghi lý do hoặc khung giờ khác bạn có thể tham gia."
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
              maxLength={CANDIDATE_NOTE_MAX_LENGTH}
              autosize
              minRows={2}
              maxRows={6}
              error={noteError}
            />
            <Group gap="xs" justify="flex-end">
              <Button
                variant="default"
                onClick={() => {
                  setDeclining(false);
                  setNote("");
                  setNoteError(null);
                }}
                disabled={sending !== null}
              >
                Quay lại
              </Button>
              <Button color="red" onClick={() => respond(false)} loading={sending === "decline"}>
                Từ chối lịch
              </Button>
            </Group>
          </Stack>
        )}
        {expired && (
          <Text size="xs" c="dimmed">
            Lịch đã qua giờ. Nhà tuyển dụng sẽ liên hệ hoặc gửi lịch mới.
          </Text>
        )}
        {interview.status === "Declined" && (
          <Text size="xs" c="dimmed">
            Nhà tuyển dụng sẽ đổi lịch nếu có thể; bạn sẽ nhận thông báo khi có lịch mới.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function Detail({ applicationId }) {
  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet(`/api/applications/${applicationId}`, { signal }),
    [applicationId],
  );
  const { opening, openCv } = useOpenCv();

  if (loading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <Stack>
      <Group justify="space-between" align="flex-start">
        <Stack gap={2}>
          <Anchor component={Link} to={`/jobs/${data.job_id}`} fw={600}>
            {data.job_title}
          </Anchor>
          <Text size="xs" c="dimmed">
            Nộp lúc {formatDateTime(data.applied_at)}
          </Text>
        </Stack>
        <StatusBadge status={data.status} />
      </Group>

      <CandidateInterview
        applicationId={data.id}
        closed={data.status === "Approved" || data.status === "Rejected"}
      />

      <Button
        variant="light"
        leftSection={<IconFileTypePdf size={16} />}
        onClick={() => openCv(data.id)}
        loading={opening}
        w="fit-content"
      >
        Xem CV đã nộp
      </Button>

      {data.cover_letter && (
        <Stack gap={4}>
          <Text fw={500} size="sm">
            Thư giới thiệu
          </Text>
          <Text size="sm" style={{ whiteSpace: "pre-line" }}>
            {data.cover_letter}
          </Text>
        </Stack>
      )}

      <Divider label="Lịch sử trạng thái" labelPosition="left" />
      <Timeline active={data.history.length - 1} bulletSize={14} lineWidth={2}>
        {data.history.map((item) => (
          <Timeline.Item key={item.id} title={<StatusBadge status={item.new_status} />}>
            <Text size="xs" c="dimmed">
              {formatDateTime(item.changed_at)}
            </Text>
            {item.note && (
              <Text size="sm" mt={4} style={{ whiteSpace: "pre-line" }}>
                {item.note}
              </Text>
            )}
          </Timeline.Item>
        ))}
      </Timeline>
    </Stack>
  );
}

export function ApplicationDetailModal({ applicationId, onClose }) {
  return (
    <Modal opened={Boolean(applicationId)} onClose={onClose} title="Chi tiết hồ sơ" size="lg" centered>
      {applicationId && <Detail applicationId={applicationId} />}
    </Modal>
  );
}
