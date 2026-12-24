import { ActionIcon, Anchor, Button, Card, Group, Menu, Pagination, SegmentedControl, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDots, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { apiGet, apiPatch } from "../../api/client.js";
import { ConfirmModal } from "../../components/ConfirmModal.jsx";
import { EmptyState } from "../../components/EmptyState.jsx";
import { useJobApplicationStats } from "../../components/JobApplicationStats.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate } from "../../utils/format.js";
import classes from "./JobsPage.module.css";

const PAGE_SIZE = 20;
const FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "Pending", label: "Chờ duyệt" },
  { value: "Draft", label: "Nháp" },
  { value: "Open", label: "Đang tuyển" },
  { value: "Removed", label: "Đã gỡ" },
  { value: "Closed", label: "Đã đóng" },
];

/** Một tin: tên, trạng thái, hạn nộp, số hồ sơ theo trạng thái, thanh tỉ lệ và thao tác. */
function JobRow({ job, busy, onClose, onPublish, onWithdraw }) {
  const { stats, note, bar } = useJobApplicationStats(job);
  return (
    <Card component="li" withBorder padding="md" className={classes.job}>
      <Stack gap={6} style={{ minWidth: 0 }}>
        {["Draft", "Pending", "Removed"].includes(job.status) ? (
          <Text fw={700} lh={1.35} lineClamp={2} style={{ overflowWrap: "anywhere" }}>
            {job.title}
          </Text>
        ) : (
          <Anchor component={Link} to={`/jobs/${job.id}`} fw={700} lh={1.35} lineClamp={2} style={{ overflowWrap: "anywhere" }}>
            {job.title}
          </Anchor>
        )}
        <Group gap="sm">
          <StatusBadge job status={job.status} />
          <Text size="sm" c="dimmed">
            {job.deadline ? `Hạn nộp ${formatDate(job.deadline)}` : `Đăng ${formatDate(job.created_at)}`}
          </Text>
        </Group>
        {job.status === "Draft" && job.rejection_reason && (
          <Text size="sm" c="red" style={{ overflowWrap: "anywhere" }}>Lý do từ chối: {job.rejection_reason}</Text>
        )}
        {job.status === "Removed" && (
          <Text size="sm" c="red" style={{ overflowWrap: "anywhere" }}>Lý do gỡ: {job.removed_reason}</Text>
        )}
      </Stack>
      {stats && <div className={classes.stats}>{stats}</div>}
      {note && <div className={classes.note}>{note}</div>}
      <Group gap="xs" justify="flex-end" wrap="nowrap">
        {["Draft", "Open"].includes(job.status) && (
          <Button component={Link} to={`/employer/jobs/${job.id}/edit`} size="xs" variant="light">
            Sửa
          </Button>
        )}
        {job.status === "Pending" && (
          <Button size="xs" variant="light" disabled={busy} onClick={() => onWithdraw(job)}>
            Rút về nháp
          </Button>
        )}
        {["Draft", "Open"].includes(job.status) && (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" disabled={busy} aria-label={`Thao tác với tin ${job.title}`}>
                <IconDots size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {job.status === "Draft" && (
                <Menu.Item disabled={busy} onClick={() => onPublish(job)}>
                  Gửi duyệt
                </Menu.Item>
              )}
              {job.status === "Open" && (
                <Menu.Item color="red" disabled={busy} onClick={() => onClose(job)}>
                  Đóng tin
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      {bar && <div className={classes.bar}>{bar}</div>}
    </Card>
  );
}

/** Tin của tôi: lọc theo trạng thái, gửi duyệt tin nháp, rút tin chờ duyệt, đóng tin (có xác nhận), sửa tin. */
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
        <Stack component="ul" gap="sm" m={0} p={0} style={{ listStyle: "none" }}>
          {data.results.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              busy={busy}
              onClose={setClosing}
              onPublish={(j) => changeStatus(j, "Pending", "Đã gửi tin chờ duyệt.")}
              onWithdraw={(j) => changeStatus(j, "Draft", "Đã rút tin về nháp.")}
            />
          ))}
        </Stack>
        {totalPages > 1 && <Pagination mt="md" value={page} onChange={setPage} total={totalPages} />}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Tin tuyển dụng"
        description="Tin của công ty và số hồ sơ ở từng trạng thái. Bấm vào số để xem danh sách hồ sơ đã lọc."
        actions={
          <Button component={Link} to="/employer/jobs/new" leftSection={<IconPlus size={16} />}>
            Đăng tin
          </Button>
        }
      />
      <Card withBorder padding="lg">
        <SegmentedControl style={{ maxWidth: "100%", overflowX: "auto" }}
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
