import { Anchor, Card, Group, Pagination, Select, Stack, Table, Text } from "@mantine/core";
import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { apiGet } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate } from "../../utils/format.js";

export const PAGE_SIZE = 20;
// Số tin tối đa đưa vào ô lọc (page_size lớn nhất của GET /api/jobs/mine).
export const JOB_OPTIONS_LIMIT = 50;

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "Pending", label: "Chờ xem" },
  { value: "Reviewed", label: "Đã xem" },
  { value: "Interviewing", label: "Phỏng vấn" },
  { value: "Approved", label: "Đã duyệt" },
  { value: "Rejected", label: "Từ chối" },
];
const STATUSES = new Set(STATUS_OPTIONS.map((o) => o.value).filter(Boolean));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Danh sách tin của tôi cho ô lọc; lỗi thì ô lọc chỉ còn "Tất cả tin", danh sách hồ sơ vẫn dùng được. */
function useJobOptions(selectedJobId) {
  const { data } = useApiData(
    (signal) => apiGet("/api/jobs/mine", { query: { page_size: JOB_OPTIONS_LIMIT }, signal }),
    [],
  );
  const options = [{ value: "", label: "Tất cả tin" }];
  for (const job of data?.results ?? []) options.push({ value: job.id, label: job.title });
  // Tin đang lọc (từ URL) nằm ngoài 50 tin đầu thì vẫn hiện để người dùng thấy đang lọc.
  if (selectedJobId && !options.some((o) => o.value === selectedJobId)) {
    options.push({ value: selectedJobId, label: "Tin đang chọn" });
  }
  return options;
}

export default function ApplicationsPage() {
  // Bộ lọc và trang nằm trên URL: F5, quay lại từ trang chi tiết hoặc link từ "Tin của tôi" vẫn giữ.
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawJobId = searchParams.get("job_id") ?? "";
  const jobId = UUID_RE.test(rawJobId) ? rawJobId : "";
  const status = STATUSES.has(searchParams.get("status")) ? searchParams.get("status") : "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const jobOptions = useJobOptions(jobId);

  const { data, error, loading, reload } = useApiData(
    (signal) =>
      apiGet("/api/applications/received", {
        query: { job_id: jobId, status, page, page_size: PAGE_SIZE },
        signal,
      }),
    [jobId, status, page],
  );

  function updateParams(changes) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value && value !== 1) next.set(key, String(value));
      else next.delete(key);
    }
    setSearchParams(next);
  }

  const totalPages = data ? Math.ceil(data.count / PAGE_SIZE) : 0;
  // Đứng ở trang đã hết hồ sơ (ví dụ sửa tay ?page=) thì về trang cuối còn hồ sơ.
  const pastLastPage = Boolean(data && data.count > 0 && data.results.length === 0 && page > totalPages);
  useEffect(() => {
    if (pastLastPage) updateParams({ page: totalPages });
    // updateParams đổi mỗi lần render; chỉ cần chạy khi phát hiện trang vượt quá.
  }, [pastLastPage, totalPages]);

  const filtered = Boolean(jobId || status);
  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.count === 0)
    content = (
      <EmptyState
        title={filtered ? "Không có hồ sơ phù hợp bộ lọc" : "Chưa có hồ sơ nào"}
        description={filtered ? undefined : "Hồ sơ ứng viên nộp vào các tin của bạn sẽ hiện ở đây."}
      />
    );
  else
    content = (
      <Stack>
        <Text size="sm" c="dimmed">
          {data.count} hồ sơ
        </Text>
        <Table.ScrollContainer minWidth={640}>
          <Table highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Ứng viên</Table.Th>
                <Table.Th>Tin</Table.Th>
                <Table.Th>Ngày nộp</Table.Th>
                <Table.Th>Trạng thái</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.results.map((item) => {
                const to = `/employer/applications/${item.id}`;
                return (
                  <Table.Tr key={item.id} style={{ cursor: "pointer" }} onClick={() => navigate(to)}>
                    <Table.Td>
                      <Anchor component={Link} to={to} fw={500} onClick={(e) => e.stopPropagation()}>
                        {item.candidate_name}
                      </Anchor>
                      <Text size="xs" c="dimmed">
                        {item.candidate_email}
                      </Text>
                    </Table.Td>
                    <Table.Td>{item.job_title}</Table.Td>
                    <Table.Td>{formatDate(item.applied_at)}</Table.Td>
                    <Table.Td>
                      <StatusBadge status={item.status} />
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {totalPages > 1 && (
          <Group justify="center">
            <Pagination
              total={totalPages}
              value={Math.min(page, totalPages)}
              onChange={(p) => updateParams({ page: p })}
            />
          </Group>
        )}
      </Stack>
    );

  return (
    <>
      <PageHeader title="Hồ sơ nhận được" description="Hồ sơ ứng viên nộp vào các tin của bạn." />
      <Card withBorder padding="lg">
        <Stack>
          <Group>
            <Select
              aria-label="Lọc theo tin"
              data={jobOptions}
              value={jobId}
              onChange={(value) => updateParams({ job_id: value ?? "", page: 1 })}
              allowDeselect={false}
              searchable
              nothingFoundMessage="Không có tin phù hợp"
              w={280}
            />
            <Select
              aria-label="Lọc theo trạng thái"
              data={STATUS_OPTIONS}
              value={status}
              onChange={(value) => updateParams({ status: value ?? "", page: 1 })}
              allowDeselect={false}
              w={200}
            />
          </Group>
          {content}
        </Stack>
      </Card>
    </>
  );
}
