import { Alert, Badge, Button, Group, Modal, Pagination, Paper, Stack, Table, NativeSelect, Text, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { apiGet, apiPatch } from "../../api/client.js";
import { ROLE_LABELS } from "../../auth/mode.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import classes from "./AccountsPage.module.css";

const PAGE_SIZE = 20;

export default function AccountsPage() {
  const [params, setParams] = useSearchParams();
  const page = Number(params.get("page") || 1);
  const q = params.get("q") ?? "";
  const role = params.get("role") ?? "";
  const active = params.get("is_active") ?? "";

  function update(key, value) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, String(value));
    else next.delete(key);
    setParams(next);
  }
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const { data, loading, error, reload, setData } = useApiData(
    (signal) => apiGet("/api/users/accounts", { query: { page, q, role, is_active: active }, signal }),
    [page, q, role, active],
  );

  async function confirmChange(event) {
    event.preventDefault();
    const lock = target.is_active;
    if (saving || (lock && !reason.trim())) return;
    setSaving(true);
    setFailure("");
    try {
      const updated = await apiPatch(
        `/api/users/${target.id}/${lock ? "lock" : "unlock"}`,
        lock ? { reason: reason.trim() } : {},
      );
      setData((prev) => ({
        ...prev,
        results: prev.results.map((user) => user.id === target.id ? { ...user, ...updated } : user),
      }));
      setTarget(null);
    } catch (err) {
      setFailure(err.message || "Không thể cập nhật tài khoản.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack>
      <PageHeader title="Tài khoản" description="Khóa tài khoản vi phạm và mở lại khi cần." />
      <Paper withBorder>
        <Group align="end" className={classes.filters}>
          <form onSubmit={(event) => {
            event.preventDefault();
            update("q", event.currentTarget.elements.email.value.trim());
          }}>
            <Group align="end" gap="xs">
              <TextInput key={q} label="Tìm theo email" name="email" defaultValue={q} maxLength={200}
                placeholder="Nhập một phần email" />
              <Button type="submit" variant="default">Tìm</Button>
            </Group>
          </form>
          <NativeSelect label="Vai trò" value={role} onChange={(e) => update("role", e.currentTarget.value)}
            data={[{ value: "", label: "Tất cả vai trò" },
              ...Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))]} />
          <NativeSelect label="Trạng thái" value={active} onChange={(e) => update("is_active", e.currentTarget.value)}
            data={[
              { value: "", label: "Tất cả trạng thái" },
              { value: "true", label: "Đang hoạt động" },
              { value: "false", label: "Đã khóa" },
            ]} />
          {(q || role || active) && <Button variant="subtle" onClick={() => setParams({})}>Xóa bộ lọc</Button>}
        </Group>
        {loading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> :
          !data?.results.length ? <EmptyState title={q || role || active ? "Không tìm thấy tài khoản phù hợp" : "Chưa có tài khoản"} /> : (
            <>
              <Table.ScrollContainer minWidth={620}>
                <Table verticalSpacing="sm" horizontalSpacing="lg" highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      {["Email", "Vai trò", "Trạng thái", "Thao tác"].map((label) =>
                        <Table.Th key={label}>{label}</Table.Th>)}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {data.results.map((user) => (
                      <Table.Tr key={user.id}>
                        <Table.Td fw={600} style={{ overflowWrap: "anywhere" }}>{user.email}</Table.Td>
                        <Table.Td>{ROLE_LABELS[user.role] ?? user.role}</Table.Td>
                        <Table.Td maw={320}>
                          <Badge variant="light" color={user.is_active ? "teal" : "red"}>
                            {user.is_active ? "Đang hoạt động" : "Đã khóa"}
                          </Badge>
                          {!user.is_active && <Text size="sm" mt={4} style={{ overflowWrap: "anywhere" }}>{user.lock_reason}</Text>}
                        </Table.Td>
                        <Table.Td>
                          {user.role !== "admin" && (
                            <Button size="xs" variant="light" color={user.is_active ? "red" : "peacock"}
                              aria-label={`${user.is_active ? "Khóa" : "Mở khóa"} ${user.email}`}
                              onClick={() => {
                                setTarget(user);
                                setReason("");
                                setFailure("");
                              }}>
                              {user.is_active ? "Khóa" : "Mở khóa"}
                            </Button>
                          )}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              <Group justify="space-between" className={classes.footer}>
                <Text size="sm" c="gray.7">{data.count.toLocaleString("vi-VN")} tài khoản</Text>
                {data.count > PAGE_SIZE && (
                  <Pagination total={Math.ceil(data.count / PAGE_SIZE)} value={page} onChange={(value) => update("page", value)} />
                )}
              </Group>
            </>
          )}
      </Paper>
      <Modal opened={!!target} onClose={() => !saving && setTarget(null)}
        title={target?.is_active ? "Khóa tài khoản" : "Mở khóa tài khoản"}>
        {target && (
          <form onSubmit={confirmChange}>
            <Stack>
              <Text>{target.email}</Text>
              {target.is_active && (
                <Stack gap="xs">
                  <Text size="sm">Sau khi khóa, người dùng có thể tiếp tục sử dụng tài khoản tối đa 15 phút cho đến khi token hiện tại hết hạn.</Text>
                  <Textarea required label="Lý do khóa" maxLength={500} disabled={saving}
                  value={reason} onChange={(event) => setReason(event.currentTarget.value)} />
                </Stack>
              )}
              {failure && <Alert role="alert" color="red">{failure}</Alert>}
              <Group justify="end">
                <Button variant="default" disabled={saving} onClick={() => setTarget(null)}>Hủy</Button>
                <Button type="submit" loading={saving} color={target.is_active ? "red" : "peacock"}
                  disabled={target.is_active && !reason.trim()}>Xác nhận</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </Stack>
  );
}
