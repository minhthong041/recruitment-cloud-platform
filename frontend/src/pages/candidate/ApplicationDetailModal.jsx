import { Anchor, Button, Divider, Group, Modal, Stack, Text, Timeline } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFileTypePdf } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { apiGet } from "../../api/client.js";
import { ErrorState } from "../../components/ErrorState.jsx";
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
