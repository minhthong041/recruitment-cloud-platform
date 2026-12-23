import { Alert, Badge, Button, Group, Modal, Pagination, Stack, Table, Text, Textarea } from "@mantine/core";
import { useState } from "react";
import { apiGet, apiPatch } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { useApiData } from "../../hooks/useApiData.js";

const roles = { candidate: "Ứng viên", employer: "Nhà tuyển dụng", admin: "Quản trị viên" };

export default function AccountsPage() {
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const { data, loading, error, reload, setData } = useApiData(
    (signal) => apiGet("/api/users/accounts", { query: { page }, signal }),
    [page],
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
      <PageHeader title="Quản lý tài khoản" />
      {loading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> :
        !data?.results.length ? <EmptyState title="Chưa có tài khoản" /> : (
          <>
            <Table.ScrollContainer minWidth={620}>
              <Table verticalSpacing="md" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    {["Email", "Vai trò", "Trạng thái", "Thao tác"].map((label) =>
                      <Table.Th key={label}>{label}</Table.Th>)}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.results.map((user) => (
                    <Table.Tr key={user.id}>
                      <Table.Td>{user.email}</Table.Td>
                      <Table.Td>{roles[user.role] ?? user.role}</Table.Td>
                      <Table.Td maw={320}>
                        <Badge color={user.is_active ? "teal" : "red"}>
                          {user.is_active ? "Đang hoạt động" : "Đã khóa"}
                        </Badge>
                        {!user.is_active && <Text size="sm" style={{ overflowWrap: "anywhere" }}>{user.lock_reason}</Text>}
                      </Table.Td>
                      <Table.Td>
                        {user.role !== "admin" && (
                          <Button size="xs" variant="light" color={user.is_active ? "red" : "blue"}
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
            {data.count > 20 && <Pagination total={Math.ceil(data.count / 20)} value={page} onChange={setPage} />}
          </>
        )}
      <Modal opened={!!target} onClose={() => !saving && setTarget(null)}
        title={target?.is_active ? "Khóa tài khoản" : "Mở khóa tài khoản"}>
        {target && (
          <form onSubmit={confirmChange}>
            <Stack>
              <Text>{target.email}</Text>
              {target.is_active && (
                <Textarea required label="Lý do khóa" maxLength={500} disabled={saving}
                  value={reason} onChange={(event) => setReason(event.currentTarget.value)} />
              )}
              {failure && <Alert role="alert" color="red">{failure}</Alert>}
              <Group justify="end">
                <Button variant="default" disabled={saving} onClick={() => setTarget(null)}>Hủy</Button>
                <Button type="submit" loading={saving} color={target.is_active ? "red" : "blue"}
                  disabled={target.is_active && !reason.trim()}>Xác nhận</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </Stack>
  );
}
