import { ActionIcon, Button, Card, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconMapPin, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../api/client.js";
import { ConfirmModal } from "../../../components/ConfirmModal.jsx";
import { EmptyState } from "../../../components/EmptyState.jsx";
import { ErrorState } from "../../../components/ErrorState.jsx";
import { LoadingState } from "../../../components/LoadingState.jsx";
import { useApiData } from "../../../hooks/useApiData.js";
import { blankToNull } from "../../../utils/format.js";

function AddressForm({ address, provinces, onSaved, onCancel }) {
  const form = useForm({
    initialValues: {
      province_code: address?.province?.code ?? address?.ward?.province_code ?? null,
      ward_code: address?.ward?.code ?? null,
      address_line_text1: address?.address_line_text1 ?? "",
      address_line_text2: address?.address_line_text2 ?? "",
    },
    validate: {
      province_code: (v) => (v ? null : "Chọn tỉnh/thành."),
      ward_code: (v) => (v ? null : "Chọn xã/phường."),
      address_line_text1: (v) => (v.trim() ? null : "Nhập số nhà, tên đường."),
    },
  });
  const provinceCode = form.values.province_code;
  const wards = useApiData(
    (signal) => (provinceCode ? apiGet(`/api/users/provinces/${provinceCode}/wards`, { signal }) : Promise.resolve([])),
    [provinceCode],
  );
  const [saving, setSaving] = useState(false);

  async function handleSubmit(values) {
    const payload = {
      ward_code: values.ward_code,
      address_line_text1: values.address_line_text1.trim(),
      address_line_text2: blankToNull(values.address_line_text2),
    };
    setSaving(true);
    try {
      const saved = address
        ? await apiPatch(`/api/users/me/addresses/${address.id}`, payload)
        : await apiPost("/api/users/me/addresses", payload);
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
        <Select
          label="Tỉnh/thành"
          withAsterisk
          searchable
          data={provinces.map((p) => ({ value: p.code, label: p.name }))}
          {...form.getInputProps("province_code")}
          onChange={(value) => {
            form.setFieldValue("province_code", value);
            form.setFieldValue("ward_code", null);
          }}
        />
        {/* `error` đặt sau getInputProps để lỗi tải danh sách xã không bị lỗi form (undefined) ghi đè. */}
        <Select
          label="Xã/phường"
          withAsterisk
          searchable
          disabled={!provinceCode || wards.loading}
          placeholder={wards.loading && provinceCode ? "Đang tải..." : undefined}
          data={(wards.data ?? []).map((w) => ({ value: w.code, label: w.name }))}
          {...form.getInputProps("ward_code")}
          error={form.errors.ward_code ?? wards.error?.message}
        />
        <TextInput label="Số nhà, tên đường" withAsterisk maxLength={100} {...form.getInputProps("address_line_text1")} />
        <TextInput label="Địa chỉ bổ sung" placeholder="Tòa nhà, tầng..." maxLength={45} {...form.getInputProps("address_line_text2")} />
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

export function AddressesTab() {
  const { data, error, loading, reload, setData } = useApiData(async (signal) => {
    const [addresses, provinces] = await Promise.all([
      apiGet("/api/users/me/addresses", { signal }),
      apiGet("/api/users/provinces", { signal }),
    ]);
    return { addresses, provinces };
  });
  const [editing, setEditing] = useState(undefined);
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  function handleSaved(saved) {
    setData((prev) => {
      const exists = prev.addresses.some((item) => item.id === saved.id);
      const addresses = exists
        ? prev.addresses.map((item) => (item.id === saved.id ? saved : item))
        : [...prev.addresses, saved];
      return { ...prev, addresses };
    });
    notifications.show({ color: "green", message: "Đã lưu địa chỉ." });
    setEditing(undefined);
  }

  async function handleDelete() {
    setDeletingBusy(true);
    try {
      await apiDelete(`/api/users/me/addresses/${deleting.id}`);
      setData((prev) => ({ ...prev, addresses: prev.addresses.filter((item) => item.id !== deleting.id) }));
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
          Thêm địa chỉ
        </Button>
      </Group>

      {data.addresses.length === 0 ? (
        <EmptyState title="Chưa có địa chỉ" />
      ) : (
        data.addresses.map((item) => (
          <Card key={item.id} withBorder padding="md">
            <Group justify="space-between" wrap="nowrap">
              <Group gap="xs" wrap="nowrap">
                <IconMapPin size={18} stroke={1.5} />
                <Text size="sm">{item.full_address_text}</Text>
              </Group>
              <Group gap={4} wrap="nowrap">
                <ActionIcon variant="subtle" aria-label="Sửa địa chỉ" onClick={() => setEditing(item)}>
                  <IconPencil size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="red" aria-label="Xóa địa chỉ" onClick={() => setDeleting(item)}>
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
        title={editing ? "Sửa địa chỉ" : "Thêm địa chỉ"}
        centered
      >
        {editing !== undefined && (
          <AddressForm
            address={editing}
            provinces={data.provinces}
            onSaved={handleSaved}
            onCancel={() => setEditing(undefined)}
          />
        )}
      </Modal>

      <ConfirmModal
        opened={Boolean(deleting)}
        title="Xóa địa chỉ"
        message={deleting ? `Xóa địa chỉ “${deleting.full_address_text}”?` : ""}
        confirmLabel="Xóa"
        loading={deletingBusy}
        onConfirm={handleDelete}
        onClose={() => setDeleting(null)}
      />
    </Stack>
  );
}
