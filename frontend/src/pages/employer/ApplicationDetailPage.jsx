import {
  Anchor,
  Avatar,
  Badge,
  Button,
  Card,
  Divider,
  Grid,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  Timeline,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowLeft, IconFileTypePdf } from "@tabler/icons-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { apiGet, apiPatch } from "../../api/client.js";
import { mediaUrl } from "../../api/uploads.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { RichText } from "../../components/RichText.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate, formatDateTime } from "../../utils/format.js";
import { useOpenCv } from "../candidate/ApplicationDetailModal.jsx";
import { useInterview } from "../../components/InterviewCard.jsx";
import { EmployerInterviewCard, InterviewFormModal } from "./InterviewSection.jsx";

export const NOTE_MAX_LENGTH = 1000;

// Các thao tác đổi trạng thái; `from` theo bảng chuyển trạng thái của PATCH /api/applications/{id}/status.
export const STATUS_ACTIONS = [
  {
    status: "Reviewed",
    label: "Đánh dấu đã xem",
    color: "blue",
    variant: "default",
    from: ["Pending"],
    confirm: "Đánh dấu hồ sơ là đã xem?",
  },
  {
    status: "Interviewing",
    label: "Mời phỏng vấn",
    color: "violet",
    variant: "light",
    from: ["Pending", "Reviewed"],
    // Mở form đặt lịch (POST /interview): API tự chuyển hồ sơ sang Interviewing.
    schedule: true,
  },
  {
    status: "Rejected",
    label: "Từ chối",
    color: "red",
    variant: "light",
    from: ["Pending", "Reviewed", "Interviewing"],
    confirm: "Từ chối hồ sơ này? Sau khi từ chối không đổi lại được.",
  },
  {
    status: "Approved",
    label: "Duyệt",
    color: "green",
    variant: "filled",
    from: ["Pending", "Reviewed", "Interviewing"],
    confirm: "Duyệt hồ sơ này? Sau khi duyệt không đổi lại được.",
  },
];

/** Hộp xác nhận đổi trạng thái kèm lời nhắn tùy chọn cho ứng viên. */
function StatusModal({ action, applicationId, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    setNoteError(null);
    try {
      const trimmed = note.trim();
      const updated = await apiPatch(`/api/applications/${applicationId}/status`, {
        status: action.status,
        note: trimmed || null,
      });
      notifications.show({ color: "green", message: "Đã cập nhật trạng thái hồ sơ." });
      onDone(updated);
    } catch (error) {
      if (error.fieldErrors?.note) {
        setNoteError(error.fieldErrors.note);
      } else {
        notifications.show({ color: "red", message: error.message });
        // 409: trạng thái đã bị đổi ở nơi khác → đóng hộp và tải lại để hiện trạng thái mới.
        // Lỗi khác (mạng, 5xx) giữ hộp mở để không mất lời nhắn và bấm lại được.
        if (error.status === 409) onDone(null);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal opened onClose={saving ? () => {} : onClose} title={action.label} centered>
      <Stack>
        <Text size="sm">{action.confirm}</Text>
        <Textarea
          label="Lời nhắn cho ứng viên"
          description="Không bắt buộc, ví dụ lý do từ chối hoặc bước tiếp theo."
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          maxLength={NOTE_MAX_LENGTH}
          autosize
          minRows={3}
          maxRows={8}
          error={noteError}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button color={action.color} onClick={submit} loading={saving}>
            {action.label}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Hồ sơ ứng viên lấy từ User Service; lỗi chỉ ảnh hưởng khung này. */
function CandidateProfile({ candidateId }) {
  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet(`/api/users/${candidateId}/candidate-profile`, { signal }),
    [candidateId],
  );

  if (loading) return <LoadingState />;
  if (error?.status === 404)
    return (
      <Text size="sm" c="dimmed">
        Ứng viên chưa có hồ sơ chi tiết.
      </Text>
    );
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const avatar = mediaUrl(data.avatar_key);
  return (
    <Stack gap="sm">
      <Group gap="sm">
        <Avatar src={avatar} name={data.full_name} color="initials" />
        <Stack gap={0}>
          <Text fw={500}>{data.full_name}</Text>
          {data.experience_years !== null && data.experience_years !== undefined && (
            <Text size="xs" c="dimmed">
              {data.experience_years} năm kinh nghiệm
            </Text>
          )}
        </Stack>
      </Group>
      {data.bio && (
        <RichText size="sm">{data.bio}</RichText>
      )}

      <Text fw={500} size="sm">
        Kỹ năng
      </Text>
      {data.skills.length === 0 ? (
        <Text size="sm" c="dimmed">
          Chưa khai báo kỹ năng.
        </Text>
      ) : (
        <Group gap={6}>
          {data.skills.map((skill) => (
            <Badge key={skill.skill_id} variant="light" color="gray">
              {skill.name ?? `Kỹ năng #${skill.skill_id}`}
              {skill.years_of_experience ? ` · ${skill.years_of_experience} năm` : ""}
            </Badge>
          ))}
        </Group>
      )}

      <Text fw={500} size="sm">
        Kinh nghiệm làm việc
      </Text>
      {data.experiences.length === 0 ? (
        <Text size="sm" c="dimmed">
          Chưa khai báo kinh nghiệm.
        </Text>
      ) : (
        <Stack gap={6}>
          {data.experiences.map((exp) => (
            <div key={exp.id}>
              <Text size="sm" fw={500}>
                {exp.job_title} · {exp.company_name}
              </Text>
              <Text size="xs" c="dimmed">
                {formatDate(exp.start_date)} – {exp.end_date ? formatDate(exp.end_date) : "nay"}
              </Text>
            </div>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

export default function ApplicationDetailPage() {
  const { id } = useParams();
  const { data, error, loading, reload, setData } = useApiData(
    (signal) => apiGet(`/api/applications/${id}`, { signal }),
    [id],
  );
  const { opening, openCv } = useOpenCv();
  const [action, setAction] = useState(null);
  const [scheduling, setScheduling] = useState(false);
  const interviewState = useInterview(id);

  const back = (
    <Button component={Link} to="/employer/applications" variant="subtle" leftSection={<IconArrowLeft size={16} />}>
      Hồ sơ nhận được
    </Button>
  );

  if (loading)
    return (
      <>
        <PageHeader title="Chi tiết hồ sơ" actions={back} />
        <LoadingState />
      </>
    );
  if (error)
    return (
      <>
        <PageHeader title="Chi tiết hồ sơ" actions={back} />
        <ErrorState error={error} onRetry={error.status === 404 ? undefined : reload} />
      </>
    );

  const actions = STATUS_ACTIONS.filter((a) => a.from.includes(data.status));

  function handleDone(updated) {
    setAction(null);
    if (updated) setData(updated);
    else reload();
  }

  // Lịch đổi có thể kéo theo trạng thái hồ sơ (đặt lịch → Interviewing) nên tải lại cả hồ sơ.
  function handleInterviewChanged(saved) {
    setScheduling(false);
    if (saved) interviewState.setData(saved);
    else interviewState.reload();
    reload();
  }

  return (
    <>
      <PageHeader title={data.candidate_name} description={`Ứng tuyển: ${data.job_title}`} actions={back} />

      <Card withBorder padding="md" mb="md">
        <Group justify="space-between">
          <Group gap="sm">
            <StatusBadge status={data.status} />
            <Text size="sm" c="dimmed">
              Nộp lúc {formatDateTime(data.applied_at)}
            </Text>
          </Group>
          <Group gap="xs">
            <Button
              variant="default"
              leftSection={<IconFileTypePdf size={16} />}
              onClick={() => openCv(data.id)}
              loading={opening}
            >
              Tải CV
            </Button>
            {actions.map((a) => (
              <Button
                key={a.status}
                color={a.color}
                variant={a.variant}
                onClick={() => (a.schedule ? setScheduling(true) : setAction(a))}
              >
                {a.label}
              </Button>
            ))}
          </Group>
        </Group>
        {actions.length === 0 && (
          <Text size="xs" c="dimmed" mt="xs">
            Hồ sơ đã {data.status === "Approved" ? "được duyệt" : "bị từ chối"}, không đổi trạng thái được nữa.
          </Text>
        )}
      </Card>

      <Grid>
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Card withBorder padding="lg">
            <Stack>
              <Stack gap={2}>
                <Text fw={600}>Thông tin ứng viên</Text>
                <Text size="sm">
                  Email:{" "}
                  <Anchor href={`mailto:${data.candidate_email}`} size="sm">
                    {data.candidate_email}
                  </Anchor>
                </Text>
                <Text size="sm">
                  Tin:{" "}
                  <Anchor component={Link} to={`/jobs/${data.job_id}`} size="sm">
                    {data.job_title}
                  </Anchor>
                </Text>
              </Stack>
              <Divider />
              <CandidateProfile candidateId={data.candidate_id} />
              <Divider />
              <Text fw={500} size="sm">
                Thư giới thiệu
              </Text>
              {data.cover_letter ? (
                <Text size="sm" style={{ whiteSpace: "pre-line" }}>
                  {data.cover_letter}
                </Text>
              ) : (
                <Text size="sm" c="dimmed">
                  Ứng viên không gửi thư giới thiệu.
                </Text>
              )}
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <EmployerInterviewCard
            applicationId={data.id}
            status={data.status}
            interviewState={interviewState}
            onChanged={handleInterviewChanged}
            onSchedule={() => setScheduling(true)}
          />
          <Card withBorder padding="lg">
            <Text fw={600} mb="md">
              Lịch sử trạng thái
            </Text>
            <Timeline active={data.history.length - 1} bulletSize={14} lineWidth={2}>
              {data.history.map((item) => (
                <Timeline.Item key={item.id} title={<StatusBadge status={item.new_status} />}>
                  <Text size="xs" c="dimmed">
                    {formatDateTime(item.changed_at)}
                    {item.old_status === null ? " · Ứng viên nộp hồ sơ" : ""}
                  </Text>
                  {item.note && (
                    <Text size="sm" mt={4} style={{ whiteSpace: "pre-line" }}>
                      {item.note}
                    </Text>
                  )}
                </Timeline.Item>
              ))}
            </Timeline>
          </Card>
        </Grid.Col>
      </Grid>

      {action && (
        <StatusModal action={action} applicationId={data.id} onClose={() => setAction(null)} onDone={handleDone} />
      )}
      {scheduling && (
        <InterviewFormModal
          applicationId={data.id}
          onClose={() => setScheduling(false)}
          onDone={handleInterviewChanged}
        />
      )}
    </>
  );
}
