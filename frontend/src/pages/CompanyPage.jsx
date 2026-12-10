import { Anchor, Avatar, Box, Card, Group, Pagination, Paper, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { apiGet } from "../api/client.js";
import { mediaUrl } from "../api/uploads.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { JobGrid } from "../components/JobCard.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { RichText } from "../components/RichText.jsx";
import { SectionTitle } from "../components/SectionTitle.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { safeHttpUrl } from "../utils/format.js";

const DEFAULT_TITLE = "Hồ sơ công ty";
const PAGE_SIZE = 12;

function readPage(params) {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  return Number.isFinite(page) && page > 1 ? page : 1;
}

/** Tin đang tuyển của công ty, có phân trang; báo tổng số tin lên trang qua `onCount`. */
function OpenJobs({ employerId, onCount }) {
  const [params, setParams] = useSearchParams();
  const page = readPage(params);
  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet("/api/jobs", { query: { employer_id: employerId, page, page_size: PAGE_SIZE }, signal }),
    [employerId, page],
  );

  const goTo = (value) => setParams(value > 1 ? { page: String(value) } : {});
  // Trang trên link cũ không còn (công ty đóng bớt tin) → API trả 404: về trang 1.
  useEffect(() => {
    if (error?.status === 404 && page > 1) setParams({});
  }, [error, page, setParams]);
  const count = data?.count ?? null;
  useEffect(() => onCount(count), [count, onCount]);

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.results.length === 0) {
    content = <EmptyState title="Chưa có tin đang tuyển" description="Công ty hiện chưa đăng tin nào còn nhận hồ sơ." />;
  } else {
    const totalPages = Math.max(1, Math.ceil(data.count / PAGE_SIZE));
    content = (
      <>
        <JobGrid jobs={data.results} />
        {totalPages > 1 && (
          <Group justify="center" mt="lg">
            <Pagination value={page} onChange={goTo} total={totalPages} />
          </Group>
        )}
      </>
    );
  }

  return (
    <>
      <SectionTitle mt="xl" mb="md">
        Việc làm đang tuyển{data ? ` (${data.count})` : ""}
      </SectionTitle>
      {content}
    </>
  );
}

/** Hồ sơ công ty công khai (`/companies/:id`, id = Cognito sub của nhà tuyển dụng): ảnh bìa màu, giới thiệu, tin đang tuyển. */
export default function CompanyPage() {
  const { id } = useParams();
  const [openCount, setOpenCount] = useState(null);
  const { data: company, error, loading, reload } = useApiData(
    (signal) => apiGet(`/api/users/${id}/company-profile`, { signal }),
    [id],
  );

  if (loading) {
    return (
      <>
        <PageHeader title={DEFAULT_TITLE} />
        <LoadingState />
      </>
    );
  }
  if (error?.status === 404) {
    return (
      <>
        <PageHeader title="Không tìm thấy công ty" />
        <EmptyState title="Công ty không tồn tại" description="Có thể link đã sai hoặc nhà tuyển dụng chưa tạo hồ sơ công ty." />
      </>
    );
  }
  if (error) {
    return (
      <>
        <PageHeader title={DEFAULT_TITLE} />
        <ErrorState error={error} onRetry={reload} />
      </>
    );
  }

  const website = safeHttpUrl(company.website);
  return (
    <>
      <Paper withBorder radius="lg" mb="lg" style={{ overflow: "hidden" }}>
        <Box
          h={110}
          style={{ background: "linear-gradient(135deg, var(--mantine-color-peacock-9), var(--mantine-color-peacock-6))" }}
        />
        <Group gap="md" px="lg" pb="lg" wrap="nowrap" align="flex-end">
          <Avatar
            src={mediaUrl(company.logo_key)}
            name={company.company_name}
            color="initials"
            radius="md"
            size={88}
            mt={-44}
            bg="white"
            style={{ flexShrink: 0, border: "4px solid white", boxShadow: "var(--mantine-shadow-md)" }}
          />
          <Stack gap={2} pt="sm" style={{ minWidth: 0 }}>
            <Title order={2} style={{ overflowWrap: "anywhere" }}>
              {company.company_name}
            </Title>
            <Group gap="md" wrap="wrap">
              {website && (
                <Anchor href={website} target="_blank" rel="noopener noreferrer" size="sm" truncate>
                  {website}
                </Anchor>
              )}
              {openCount != null && (
                <Text size="sm" c="dimmed">
                  {openCount.toLocaleString("vi-VN")} việc làm đang tuyển
                </Text>
              )}
            </Group>
          </Stack>
        </Group>
      </Paper>
      <Card withBorder padding="lg" radius="md">
        <SectionTitle>Giới thiệu công ty</SectionTitle>
        {company.description ? (
          <RichText>{company.description}</RichText>
        ) : (
          <Text c="dimmed">Công ty chưa có phần giới thiệu.</Text>
        )}
      </Card>
      <OpenJobs employerId={id} onCount={setOpenCount} />
    </>
  );
}
