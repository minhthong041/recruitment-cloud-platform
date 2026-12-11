import { Anchor, Button, Card, Group, Pagination, Select, Stack, Table, Text } from "@mantine/core";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { apiGet } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate } from "../../utils/format.js";
import { ApplicationDetailModal } from "./ApplicationDetailModal.jsx";

export const PAGE_SIZE = 20;

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "Pending", label: "Chờ xem" },
  { value: "Reviewed", label: "Đã xem" },
  { value: "Interviewing", label: "Phỏng vấn" },
  { value: "Approved", label: "Đã duyệt" },
  { value: "Rejected", label: "Từ chối" },
];
const STATUSES = new Set(STATUS_OPTIONS.map((o) => o.value).filter(Boolean));

export default function ApplicationsPage() {
  // Bộ lọc và trang nằm trên URL: F5 hoặc quay lại vẫn giữ.
  const [searchParams, setSearchParams] = useSearchParams();
  const status = STATUSES.has(searchParams.get("status")) ? searchParams.get("status") : "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const [openId, setOpenId] = useState(null);

  const { data, error, loading, reload } = useApiData(
    (signal) =>
      apiGet("/api/applications/mine", { query: { status, page, page_size: PAGE_SIZE }, signal }),
    [status, page],
  );

  function updateParams(changes) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value && value !== 1) next.set(key, String(value));
      else next.delete(key);
    }
    setSearchParams(next);
  }

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.count === 0)
    content = (
      <EmptyState
        title={status ? "Không có hồ sơ ở trạng thái này" : "Bạn chưa nộp hồ sơ nào"}
        description={status ? undefined : "Tìm việc phù hợp và nộp hồ sơ ngay."}
        action={
          !status && (
            <Button component={Link} to="/jobs" variant="light">
              Tìm việc làm
            </Button>
          )
        }
      />
    );
  else {
    const totalPages = Math.ceil(data.count / PAGE_SIZE);
    content = (
      <Stack>
        <Text size="sm" c="dimmed">
          {data.count} hồ sơ
        </Text>
        <Table.ScrollContainer minWidth={560}>
          <Table highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Tin tuyển dụng</Table.Th>
                <Table.Th>Ngày nộp</Table.Th>
                <Table.Th>Trạng thái</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.results.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    <Anchor component={Link} to={`/jobs/${item.job_id}`}>
                      {item.job_title}
                    </Anchor>
                  </Table.Td>
                  <Table.Td>{formatDate(item.applied_at)}</Table.Td>
                  <Table.Td>
                    <StatusBadge status={item.status} />
                  </Table.Td>
                  <Table.Td ta="right">
                    <Button variant="subtle" size="xs" onClick={() => setOpenId(item.id)}>
                      Chi tiết
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {totalPages > 1 && (
          <Group justify="center">
            <Pagination total={totalPages} value={Math.min(page, totalPages)} onChange={(p) => updateParams({ page: p })} />
          </Group>
        )}
      </Stack>
    );
  }

  return (
    <>
      <PageHeader title="Việc đã nộp" description="Các hồ sơ bạn đã nộp và trạng thái xử lý." />
      <Card withBorder padding="lg">
        <Stack>
          <Select
            aria-label="Lọc theo trạng thái"
            data={STATUS_OPTIONS}
            value={status}
            onChange={(value) => updateParams({ status: value ?? "", page: 1 })}
            allowDeselect={false}
            maw={240}
          />
          {content}
        </Stack>
      </Card>
      <ApplicationDetailModal applicationId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
