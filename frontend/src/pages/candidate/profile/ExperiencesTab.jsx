import { ActionIcon, Button, Card, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../api/client.js";
import { ConfirmModal } from "../../../components/ConfirmModal.jsx";
import { EmptyState } from "../../../components/EmptyState.jsx";
import { ErrorState } from "../../../components/ErrorState.jsx";
import { LoadingState } from "../../../components/LoadingState.jsx";
import { RichText } from "../../../components/RichText.jsx";
import { RichTextarea } from "../../../components/RichTextarea.jsx";
import { useApiData } from "../../../hooks/useApiData.js";
import { blankToNull, formatDate } from "../../../utils/format.js";

const EMPTY = { company_name: "", job_title: "", start_date: "", end_date: "", description: "" };

function ExperienceForm({ experience, onSaved, onCancel }) {
  const form = useForm({
    initialValues: experience
      ? {
          company_name: experience.company_name,
          job_title: experience.job_title,
          start_date: experience.start_date,
          end_date: experience.end_date ?? "",
          description: experience.description ?? "",
        }
      : EMPTY,
    validate: {
      company_name: (v) => (v.trim() ? null : "Nhập tên công ty."),
      job_title: (v) => (v.trim() ? null : "Nhập chức danh."),
      start_date: (v) => (v ? null : "Chọn ngày bắt đầu."),
      // Chuỗi YYYY-MM-DD so sánh theo thứ tự từ điển là đúng thứ tự ngày.
      end_date: (v, values) => (v && values.start_date && v < values.start_date ? "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu." : null),
    },
  });
  const [saving, setSaving] = useState(false);

  async function handleSubmit(values) {
    const payload = {
      company_name: values.company_name.trim(),
      job_title: values.job_title.trim(),
      start_date: values.start_date,
      end_date: values.end_date || null,
      description: blankToNull(values.description),
    };
    setSaving(true);
    try {
      const saved = experience
        ? await apiPatch(`/api/users/me/experiences/${experience.id}`, payload)
        : await apiPost("/api/users/me/experiences", payload);
      onSaved(saved);
    } catch (error) {
      if (error.fieldErrors) form.setErrors(error.fieldErrors);
      else notifications.show({ color: "red", message: error.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        <TextInput label="Công ty" withAsterisk maxLength={255} {...form.getInputProps("company_name")} />
        <TextInput label="Chức danh" withAsterisk maxLength={255} {...form.getInputProps("job_title")} />
        <Group grow>
          <TextInput type="date" label="Từ ngày" withAsterisk {...form.getInputProps("start_date")} />
          <TextInput type="date" label="Đến ngày" description="Để trống nếu đang làm" {...form.getInputProps("end_date")} />
        </Group>
        <RichTextarea label="Mô tả công việc" minRows={3} maxRows={8} {...form.getInputProps("description")} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Hủy
          </Button>
          <Button type="submit" loading={saving}>
            Lưu
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export function ExperiencesTab() {
  const { data, error, loading, reload, setData } = useApiData((signal) =>
    apiGet("/api/users/me/experiences", { signal }),
  );
  // editing: undefined = đóng modal, null = thêm mới, object = sửa.
  const [editing, setEditing] = useState(undefined);
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  function handleSaved(saved) {
    setData((list) => {
      const others = list.filter((item) => item.id !== saved.id);
      // Giống server: start_date giảm dần.
      return [...others, saved].sort((a, b) => b.start_date.localeCompare(a.start_date));
    });
    notifications.show({ color: "green", message: "Đã lưu kinh nghiệm." });
    setEditing(undefined);
  }

  async function handleDelete() {
    setDeletingBusy(true);
    try {
      await apiDelete(`/api/users/me/experiences/${deleting.id}`);
      setData((list) => list.filter((item) => item.id !== deleting.id));
      setDeleting(null);
    } catch (error) {
      notifications.show({ color: "red", message: error.message });
    } finally {
      setDeletingBusy(false);
    }
  }

  return (
    <Stack maw={720}>
      <Group justify="flex-end">
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing(null)}>
          Thêm kinh nghiệm
        </Button>
      </Group>

      {data.length === 0 ? (
        <EmptyState title="Chưa có kinh nghiệm làm việc" description="Thêm các công việc bạn đã làm để nhà tuyển dụng hiểu rõ hơn về bạn." />
      ) : (
        data.map((item) => (
          <Card key={item.id} withBorder padding="md">
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <Stack gap={2}>
                <Text fw={600}>{item.job_title}</Text>
                <Text size="sm">{item.company_name}</Text>
                <Text size="xs" c="dimmed">
                  {formatDate(item.start_date)} – {item.end_date ? formatDate(item.end_date) : "nay"}
                </Text>
                {item.description && (
                  <RichText size="sm" mt={4}>
                    {item.description}
                  </RichText>
                )}
              </Stack>
              <Group gap={4} wrap="nowrap">
                <ActionIcon variant="subtle" aria-label={`Sửa ${item.job_title}`} onClick={() => setEditing(item)}>
                  <IconPencil size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="red" aria-label={`Xóa ${item.job_title}`} onClick={() => setDeleting(item)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Group>
          </Card>
        ))
      )}

      <Modal
        opened={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title={editing ? "Sửa kinh nghiệm" : "Thêm kinh nghiệm"}
        centered
      >
        {editing !== undefined && (
          <ExperienceForm experience={editing} onSaved={handleSaved} onCancel={() => setEditing(undefined)} />
        )}
      </Modal>

      <ConfirmModal
        opened={Boolean(deleting)}
        title="Xóa kinh nghiệm"
        message={deleting ? `Xóa “${deleting.job_title} – ${deleting.company_name}”?` : ""}
        confirmLabel="Xóa"
        loading={deletingBusy}
        onConfirm={handleDelete}
        onClose={() => setDeleting(null)}
      />
    </Stack>
  );
}
