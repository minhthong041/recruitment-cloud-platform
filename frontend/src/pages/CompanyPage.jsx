import { Anchor, Avatar, Card, Group, Pagination, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useEffect } from "react";
import { useParams, useSearchParams } from "react-router";
import { apiGet } from "../api/client.js";
import { mediaUrl } from "../api/uploads.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { JobCard } from "../components/JobCard.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { safeHttpUrl } from "../utils/format.js";

const DEFAULT_TITLE = "Hồ sơ công ty";
const PAGE_SIZE = 12;

function readPage(params) {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  return Number.isFinite(page) && page > 1 ? page : 1;
}

function OpenJobs({ employerId }) {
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

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.results.length === 0) {
    content = <EmptyState title="Chưa có tin đang tuyển" description="Công ty hiện chưa đăng tin nào còn nhận hồ sơ." />;
  } else {
    const totalPages = Math.max(1, Math.ceil(data.count / PAGE_SIZE));
    content = (
      <>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {data.results.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </SimpleGrid>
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
      <Title order={3} mt="xl" mb="md">
        Việc đang tuyển{data ? ` (${data.count})` : ""}
      </Title>
      {content}
    </>
  );
}

/** Hồ sơ công ty công khai (`/companies/:id`, id = Cognito sub của nhà tuyển dụng) và các tin đang tuyển. */
export default function CompanyPage() {
  const { id } = useParams();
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
      <Group gap="md" mb="lg" wrap="nowrap" align="center">
        <Avatar src={mediaUrl(company.logo_key)} name={company.company_name} color="initials" radius="md" size={72} />
        <Stack gap={4} style={{ minWidth: 0 }}>
          <Title order={2}>{company.company_name}</Title>
          {website && (
            <Anchor href={website} target="_blank" rel="noopener noreferrer" truncate>
              {website}
            </Anchor>
          )}
        </Stack>
      </Group>
      <Card withBorder padding="lg">
        <Text fw={600} mb="xs">
          Giới thiệu
        </Text>
        {company.description ? (
          <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{company.description}</Text>
        ) : (
          <Text c="dimmed">Công ty chưa có phần giới thiệu.</Text>
        )}
      </Card>
      <OpenJobs employerId={id} />
    </>
  );
}
