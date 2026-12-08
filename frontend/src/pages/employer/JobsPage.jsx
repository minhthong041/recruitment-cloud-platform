import { ActionIcon, Anchor, Button, Card, Group, Menu, Pagination, SegmentedControl, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDots, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { apiGet, apiPatch } from "../../api/client.js";
import { ConfirmModal } from "../../components/ConfirmModal.jsx";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate } from "../../utils/format.js";

const PAGE_SIZE = 20;
const FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "Draft", label: "Nháp" },
  { value: "Open", label: "Đang tuyển" },
  { value: "Closed", label: "Đã đóng" },
];

/** Tin của tôi: lọc theo trạng thái, đăng tin nháp, đóng tin (có xác nhận), sửa tin chưa đóng. */
export default function JobsPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [closing, setClosing] = useState(null); // tin đang chờ xác nhận đóng
  const [busy, setBusy] = useState(false);

  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet("/api/jobs/mine", { query: { status, page, page_size: PAGE_SIZE }, signal }),
    [status, page],
  );

  // Đóng/đăng tin cuối cùng của một trang (khi đang lọc) làm trang đó vượt số trang → API trả 404: lùi một trang.
  useEffect(() => {
    if (error?.status === 404 && page > 1) setPage((p) => p - 1);
  }, [error, page]);

  async function changeStatus(job, nextStatus, doneMessage) {
    setBusy(true);
    try {
      await apiPatch(`/api/jobs/${job.id}`, { status: nextStatus });
      notifications.show({ color: "green", message: doneMessage });
      reload();
    } catch (err) {
      notifications.show({ color: "red", message: err.message });
    } finally {
      setBusy(false);
      setClosing(null);
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.count / PAGE_SIZE)) : 1;

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.results.length === 0) {
    content = (
      <EmptyState
        title="Chưa có tin nào"
        description={status ? "Không có tin ở trạng thái này." : "Đăng tin đầu tiên để bắt đầu nhận hồ sơ."}
        action={
          status ? null : (
            <Button component={Link} to="/employer/jobs/new" leftSection={<IconPlus size={16} />}>
              Đăng tin
            </Button>
          )
        }
      />
    );
  } else {
    content = (
      <>
        <Table.ScrollContainer minWidth={600}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Tiêu đề</Table.Th>
                <Table.Th>Trạng thái</Table.Th>
                <Table.Th>Hạn nộp</Table.Th>
                <Table.Th>Ngày đăng</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.results.map((job) => (
                <Table.Tr key={job.id}>
                  <Table.Td>
                    {job.status === "Draft" ? (
                      <Text fw={500}>{job.title}</Text>
                    ) : (
                      <Anchor component={Link} to={`/jobs/${job.id}`} fw={500}>
                        {job.title}
                      </Anchor>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <StatusBadge status={job.status} />
                  </Table.Td>
                  <Table.Td>{formatDate(job.deadline) || "—"}</Table.Td>
                  <Table.Td>{formatDate(job.created_at)}</Table.Td>
                  <Table.Td>
                    <Group gap="xs" justify="flex-end" wrap="nowrap">
                      {job.status !== "Closed" && (
                        <Button component={Link} to={`/employer/jobs/${job.id}/edit`} size="xs" variant="light">
                          Sửa
                        </Button>
                      )}
                      {job.status !== "Closed" && (
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon
                              variant="subtle"
                              color="gray"
                              disabled={busy}
                              aria-label={`Thao tác với tin ${job.title}`}
                            >
                              <IconDots size={16} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {job.status === "Draft" && (
                              <Menu.Item disabled={busy} onClick={() => changeStatus(job, "Open", "Đã đăng tin.")}>
                                Đăng tin
                              </Menu.Item>
                            )}
                            <Menu.Item color="red" disabled={busy} onClick={() => setClosing(job)}>
                              Đóng tin
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {totalPages > 1 && <Pagination mt="md" value={page} onChange={setPage} total={totalPages} />}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Tin tuyển dụng"
        description="Các tin của công ty: nháp, đang tuyển, đã đóng."
        actions={
          <Button component={Link} to="/employer/jobs/new" leftSection={<IconPlus size={16} />}>
            Đăng tin
          </Button>
        }
      />
      <Card withBorder padding="lg">
        <SegmentedControl
          mb="md"
          data={FILTERS}
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        />
        {content}
      </Card>
      <ConfirmModal
        opened={Boolean(closing)}
        title="Đóng tin tuyển dụng"
        message={`Đóng tin “${closing?.title ?? ""}”? Tin đã đóng không nhận hồ sơ mới và không thể mở lại hay chỉnh sửa.`}
        confirmLabel="Đóng tin"
        loading={busy}
        onConfirm={() => changeStatus(closing, "Closed", "Đã đóng tin.")}
        onClose={() => setClosing(null)}
      />
    </>
  );
}
