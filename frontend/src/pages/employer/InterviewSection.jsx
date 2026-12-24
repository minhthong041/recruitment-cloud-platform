import { Button, Card, Group, Modal, NumberInput, SegmentedControl, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { apiPatch, apiPost } from "../../api/client.js";
import { ConfirmModal } from "../../components/ConfirmModal.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { InterviewDetails, isActiveInterview } from "../../components/InterviewCard.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { fromVnInputValue, toVnInputValue } from "../../utils/format.js";

export const INTERVIEW_NOTE_MAX_LENGTH = 1000;
const LOCATION_MAX_LENGTH = 500;
const FIELDS = ["scheduled_at", "duration_minutes", "mode", "location", "note"];

function initialValues(interview) {
  if (!interview) return { scheduled_at: "", duration_minutes: 60, mode: "Online", location: "", note: "" };
  return {
    scheduled_at: toVnInputValue(interview.scheduled_at),
    duration_minutes: interview.duration_minutes,
    mode: interview.mode,
    location: interview.location,
    note: interview.note ?? "",
  };
}

/** Giá trị form → body API: giờ VN kèm +07:00, chuỗi đã bỏ khoảng trắng, ghi chú trống → null. */
export function toInterviewPayload(values) {
  return {
    scheduled_at: fromVnInputValue(values.scheduled_at),
    duration_minutes: Number(values.duration_minutes),
    mode: values.mode,
    location: values.location.trim(),
    note: values.note.trim() || null,
  };
}

/** Body PATCH: chỉ các trường đã đổi; đổi `mode` thì luôn gửi kèm `location` (theo spec). */
export function interviewChanges(interview, values) {
  const next = toInterviewPayload(values);
  const before = toInterviewPayload(initialValues(interview));
  const changes = {};
  for (const key of FIELDS) {
    if (next[key] !== before[key]) changes[key] = next[key];
  }
  if ("mode" in changes) changes.location = next.location;
  return changes;
}

/**
 * Form đặt lịch (POST) hoặc đổi lịch (PATCH, khi có `interview`). Thành công → onDone(lịch mới);
 * 409 (hồ sơ đã đóng hoặc lịch đã đổi ở nơi khác) → onDone(null) để trang tải lại.
 */
export function InterviewFormModal({ applicationId, interview, onClose, onDone }) {
  const editing = Boolean(interview);
  const [saving, setSaving] = useState(false);
  const form = useForm({
    initialValues: initialValues(interview),
    validate: {
      scheduled_at: (value) => {
        if (!value) return "Chọn ngày giờ phỏng vấn.";
        const iso = fromVnInputValue(value);
        if (!iso) return "Ngày giờ không hợp lệ.";
        // Đổi lịch mà giữ nguyên giờ cũ thì không gửi trường này, nên không cần kiểm tra.
        if (editing && value === toVnInputValue(interview.scheduled_at)) return null;
        return new Date(iso).getTime() <= Date.now() ? "Thời gian phải ở tương lai." : null;
      },
      duration_minutes: (value) =>
        Number.isInteger(value) && value >= 15 && value <= 480 ? null : "Thời lượng từ 15 đến 480 phút.",
      location: (value) => (value.trim() ? null : "Nhập link họp hoặc địa chỉ."),
    },
  });
  const online = form.values.mode === "Online";

  async function submit(values) {
    const path = `/api/applications/${applicationId}/interview`;
    let saved;
    let message = "Đã gửi lịch phỏng vấn cho ứng viên.";
    setSaving(true);
    try {
      if (editing) {
        const changes = interviewChanges(interview, values);
        if (Object.keys(changes).length === 0) {
          notifications.show({ color: "yellow", message: "Bạn chưa thay đổi thông tin nào." });
          return;
        }
        saved = await apiPatch(path, changes);
        // Chỉ sửa ghi chú: API giữ nguyên trạng thái và không báo ứng viên.
        message = Object.keys(changes).some((key) => key !== "note")
          ? "Đã đổi lịch, ứng viên sẽ được báo để xác nhận lại."
          : "Đã cập nhật ghi chú lịch phỏng vấn.";
      } else {
        saved = await apiPost(path, toInterviewPayload(values));
      }
    } catch (error) {
      const fieldErrors = Object.fromEntries(
        Object.entries(error.fieldErrors ?? {}).filter(([key]) => FIELDS.includes(key)),
      );
      if (Object.keys(fieldErrors).length > 0) {
        form.setErrors(fieldErrors);
      } else {
        notifications.show({ color: "red", message: error.message });
        // 409/404: trạng thái đã đổi ở nơi khác → đóng hộp và tải lại. Lỗi khác giữ hộp để bấm lại.
        if (error.status === 409 || error.status === 404) onDone(null);
      }
      return;
    } finally {
      setSaving(false);
    }
    notifications.show({ color: "green", message });
    onDone(saved);
  }

  return (
    <Modal
      opened
      onClose={saving ? () => {} : onClose}
      title={editing ? "Đổi lịch phỏng vấn" : "Mời phỏng vấn"}
      centered
    >
      <form onSubmit={form.onSubmit(submit)} noValidate>
        <Stack>
          {!editing && (
            <Text size="sm" c="dimmed">
              Hồ sơ sẽ chuyển sang “Phỏng vấn” và ứng viên nhận thông báo để xác nhận lịch.
            </Text>
          )}
          <TextInput
            type="datetime-local"
            label="Thời gian (giờ Việt Nam)"
            withAsterisk
            {...form.getInputProps("scheduled_at")}
          />
          <NumberInput
            label="Thời lượng (phút)"
            withAsterisk
            min={15}
            max={480}
            step={15}
            allowDecimal={false}
            {...form.getInputProps("duration_minutes")}
          />
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Hình thức
            </Text>
            <SegmentedControl
              data={[
                { value: "Online", label: "Trực tuyến" },
                { value: "Onsite", label: "Tại văn phòng" },
              ]}
              {...form.getInputProps("mode")}
            />
          </Stack>
          <TextInput
            label={online ? "Link họp" : "Địa chỉ"}
            placeholder={online ? "https://meet.google.com/..." : "Số nhà, đường, phòng họp"}
            withAsterisk
            maxLength={LOCATION_MAX_LENGTH}
            {...form.getInputProps("location")}
          />
          <Textarea
            label="Dặn dò ứng viên"
            description="Không bắt buộc, ví dụ người phỏng vấn, giấy tờ cần mang."
            maxLength={INTERVIEW_NOTE_MAX_LENGTH}
            autosize
            minRows={2}
            maxRows={6}
            {...form.getInputProps("note")}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={saving}>
              Đóng
            </Button>
            <Button type="submit" color="violet" loading={saving}>
              {editing ? "Lưu lịch mới" : "Gửi lịch phỏng vấn"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/**
 * Khung lịch phỏng vấn ở trang chi tiết hồ sơ của nhà tuyển dụng.
 * `closed` = hồ sơ đã Approved/Rejected (API trả 409 cho mọi thao tác lịch).
 */
export function EmployerInterviewCard({ applicationId, status, interviewState, onChanged, onSchedule }) {
  const { data: interview, error, loading, reload } = interviewState;
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const closed = status === "Approved" || status === "Rejected";
  const active = isActiveInterview(interview);

  async function cancel() {
    setCancelBusy(true);
    try {
      const cancelled = await apiPost(`/api/applications/${applicationId}/interview/cancel`);
      notifications.show({ color: "green", message: "Đã hủy lịch phỏng vấn." });
      onChanged(cancelled);
    } catch (err) {
      notifications.show({ color: "red", message: err.message });
      if (err.status === 409 || err.status === 404) onChanged(null);
    } finally {
      setCancelBusy(false);
      setCancelling(false);
    }
  }

  let body;
  if (loading) body = <LoadingState />;
  else if (error) body = <ErrorState error={error} onRetry={reload} />;
  else if (!interview)
    body = (
      <Text size="sm" c="dimmed">
        Chưa có lịch phỏng vấn.
      </Text>
    );
  else body = <InterviewDetails interview={interview} closed={closed} />;

  return (
    <Card withBorder padding="lg" mb="md">
      <Group justify="space-between" mb="md">
        <Text fw={600}>Lịch phỏng vấn</Text>
        {!closed && !loading && !error && (
          <Group gap="xs">
            {active ? (
              <>
                <Button size="xs" variant="light" color="violet" onClick={() => setEditing(true)}>
                  Đổi lịch
                </Button>
                <Button size="xs" variant="subtle" color="red" onClick={() => setCancelling(true)}>
                  Hủy lịch
                </Button>
              </>
            ) : (
              status === "Interviewing" && (
                <Button size="xs" variant="light" color="violet" onClick={onSchedule}>
                  Đặt lịch phỏng vấn
                </Button>
              )
            )}
          </Group>
        )}
      </Group>
      {body}

      {editing && (
        <InterviewFormModal
          applicationId={applicationId}
          interview={interview}
          onClose={() => setEditing(false)}
          onDone={(saved) => {
            setEditing(false);
            onChanged(saved);
          }}
        />
      )}
      <ConfirmModal
        opened={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={cancel}
        loading={cancelBusy}
        title="Hủy lịch phỏng vấn"
        message="Ứng viên sẽ được báo lịch đã hủy. Hồ sơ vẫn ở trạng thái phỏng vấn để bạn đặt lịch mới, duyệt hoặc từ chối."
        confirmLabel="Hủy lịch"
        color="red"
      />
    </Card>
  );
}
