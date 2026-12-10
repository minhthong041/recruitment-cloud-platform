import { Anchor, Card, Group, Pagination, Stack, Table, Text } from "@mantine/core";
import { Link, useSearchParams } from "react-router";
import { apiGet } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";

export const PAGE_SIZE = 10;

// Mỗi tin cần 4 lời gọi đếm (tổng, Pending, Approved, Rejected); "Đang xử lý" = phần còn lại
// (Reviewed + Interviewing). Application Service chưa có API thống kê, nên đếm bằng `count` của
// GET /api/applications/received với page_size=1 (không tải danh sách hồ sơ).
const COUNT_STATUSES = ["", "Pending", "Approved", "Rejected"];

async function loadCounts(jobId, signal) {
  const [total, pending, approved, rejected] = await Promise.all(
    COUNT_STATUSES.map((status) =>
      apiGet("/api/applications/received", {
        query: { job_id: jobId, status, page_size: 1 },
        signal,
      }).then((body) => body.count),
    ),
  );
  return { total, pending, approved, rejected, processing: Math.max(0, total - pending - approved - rejected) };
}

function applicationsLink(jobId, status) {
  const query = new URLSearchParams({ job_id: jobId });
  if (status) query.set("status", status);
  return `/employer/applications?${query}`;
}

function CountCell({ jobId, status, value, label }) {
  if (value === 0) return <Text c="dimmed">0</Text>;
  return (
    <Anchor component={Link} to={applicationsLink(jobId, status)} aria-label={`${value} hồ sơ ${label}`}>
      {value}
    </Anchor>
  );
}

/** Một dòng của bảng: tin và số hồ sơ theo trạng thái (lỗi đếm chỉ ảnh hưởng dòng này). */
function JobRow({ job }) {
  const isDraft = job.status === "Draft";
  const { data, error, loading } = useApiData(
    (signal) => (isDraft ? Promise.resolve(null) : loadCounts(job.id, signal)),
    [job.id, isDraft],
  );

  let cells;
  if (isDraft) {
    cells = (
      <Table.Td colSpan={5}>
        <Text size="sm" c="dimmed">
          Tin nháp chưa nhận hồ sơ.
        </Text>
      </Table.Td>
    );
  } else if (loading) {
    cells = (
      <Table.Td colSpan={5}>
        <Text size="sm" c="dimmed">
          Đang tải…
        </Text>
      </Table.Td>
    );
  } else if (error) {
    cells = (
      <Table.Td colSpan={5}>
        <Text size="sm" c="red">
          Không tải được số hồ sơ: {error.message}
        </Text>
      </Table.Td>
    );
  } else {
    cells = (
      <>
        <Table.Td>
          <CountCell jobId={job.id} status="" value={data.total} label="của tin này" />
        </Table.Td>
        <Table.Td>
          <CountCell jobId={job.id} status="Pending" value={data.pending} label="chờ xem" />
        </Table.Td>
        <Table.Td>
          {/* Reviewed + Interviewing: không có bộ lọc một trạng thái nên chỉ hiện số, không có liên kết. */}
          <Text c={data.processing === 0 ? "dimmed" : undefined}>{data.processing}</Text>
        </Table.Td>
        <Table.Td>
          <CountCell jobId={job.id} status="Approved" value={data.approved} label="đã duyệt" />
        </Table.Td>
        <Table.Td>
          <CountCell jobId={job.id} status="Rejected" value={data.rejected} label="bị từ chối" />
        </Table.Td>
      </>
    );
  }

  return (
    <Table.Tr>
      <Table.Td>
        <Text fw={500}>{job.title}</Text>
        <StatusBadge status={job.status} />
      </Table.Td>
      {cells}
    </Table.Tr>
  );
}

/** Tổng quan: mỗi tin hiện số hồ sơ theo trạng thái; bấm số để xem danh sách đã lọc (bộ lọc nằm trên URL). */
export default function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet("/api/jobs/mine", { query: { page, page_size: PAGE_SIZE }, signal }),
    [page],
  );

  const totalPages = data ? Math.ceil(data.count / PAGE_SIZE) : 0;
  function goToPage(next) {
    const params = new URLSearchParams(searchParams);
    if (next > 1) params.set("page", String(next));
    else params.delete("page");
    setSearchParams(params);
  }

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.count === 0)
    content = (
      <EmptyState
        title="Chưa có tin nào"
        description="Đăng tin để bắt đầu nhận hồ sơ."
        action={
          <Anchor component={Link} to="/employer/jobs/new">
            Đăng tin mới
          </Anchor>
        }
      />
    );
  else
    content = (
      <Stack>
        <Table.ScrollContainer minWidth={640}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Tin</Table.Th>
                <Table.Th>Tổng</Table.Th>
                <Table.Th>Chờ xem</Table.Th>
                <Table.Th>Đang xử lý</Table.Th>
                <Table.Th>Đã duyệt</Table.Th>
                <Table.Th>Từ chối</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.results.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {totalPages > 1 && (
          <Group justify="center">
            <Pagination total={totalPages} value={Math.min(page, totalPages)} onChange={goToPage} />
          </Group>
        )}
      </Stack>
    );

  return (
    <>
      <PageHeader title="Tổng quan hồ sơ" description="Số hồ sơ theo trạng thái của từng tin tuyển dụng." />
      <Card withBorder padding="lg">
        {content}
      </Card>
    </>
  );
}
