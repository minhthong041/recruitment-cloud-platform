import { Alert, Anchor, Avatar, Badge, Button, Card, Grid, Group, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft, IconInfoCircle } from "@tabler/icons-react";
import { Link, useParams } from "react-router";
import { apiGet } from "../api/client.js";
import { mediaUrl } from "../api/uploads.js";
import { ApplyButton } from "../components/ApplyButton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { formatSalary } from "../components/JobCard.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { formatDate, safeHttpUrl } from "../utils/format.js";
import { EMPLOYMENT_TYPE_LABELS, isAcceptingApplications, WORK_MODEL_LABELS } from "../utils/jobs.js";

const DEFAULT_TITLE = "Chi tiết tin tuyển dụng";

/** Văn bản nhiều dòng do nhà tuyển dụng nhập: giữ xuống dòng. */
function Paragraphs({ children }) {
  return <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</Text>;
}

function InfoRow({ label, children }) {
  return (
    <div>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text fw={500}>{children}</Text>
    </div>
  );
}

function BackLink() {
  return (
    <Button component={Link} to="/" variant="subtle" leftSection={<IconArrowLeft size={16} />} px={0}>
      Danh sách việc làm
    </Button>
  );
}

function CompanyCard({ job, company }) {
  const name = company?.company_name ?? job.company_name;
  const logoKey = company ? company.logo_key : job.company_logo_key;
  const website = safeHttpUrl(company?.website);
  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Text fw={600}>Về công ty</Text>
        <Group gap="sm" wrap="nowrap">
          <Avatar src={mediaUrl(logoKey)} name={name} color="initials" radius="md" size="lg" />
          <Stack gap={2} style={{ minWidth: 0 }}>
            <Text fw={600}>{name}</Text>
            {website && (
              <Anchor href={website} target="_blank" rel="noopener noreferrer" size="sm" truncate>
                {website}
              </Anchor>
            )}
          </Stack>
        </Group>
        {company?.description && (
          <Text size="sm" c="dimmed" lineClamp={4} style={{ whiteSpace: "pre-wrap" }}>
            {company.description}
          </Text>
        )}
        <Button component={Link} to={`/companies/${job.employer_id}`} variant="light">
          Xem công ty và các tin khác
        </Button>
      </Stack>
    </Card>
  );
}

/** Chi tiết tin (công khai): nội dung tin, thông tin chung, công ty và nút nộp hồ sơ (ApplyButton của B). */
export default function JobDetailPage() {
  const { id } = useParams();
  const { data: job, error, loading, reload } = useApiData((signal) => apiGet(`/api/jobs/${id}`, { signal }), [id]);
  const employerId = job?.employer_id;
  // Hồ sơ công ty chỉ để hiện thêm; lỗi thì dùng tên/logo đã sao chép trong tin.
  const company = useApiData(
    (signal) => (employerId ? apiGet(`/api/users/${employerId}/company-profile`, { signal }) : Promise.resolve(null)),
    [employerId],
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
        <PageHeader title="Không tìm thấy tin tuyển dụng" />
        <EmptyState
          title="Tin không tồn tại hoặc chưa được đăng"
          description="Có thể link đã sai hoặc tin đã bị gỡ."
          action={<BackLink />}
        />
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

  const accepting = isAcceptingApplications(job);
  const deadline = formatDate(job.deadline);

  return (
    <>
      <BackLink />
      <PageHeader
        title={job.title}
        description={
          <>
            <Anchor component={Link} to={`/companies/${job.employer_id}`} inherit>
              {job.company_name}
            </Anchor>
            {` · ${job.province?.name ?? ""}`}
            {deadline && ` · Hạn nộp ${deadline}`}
          </>
        }
        actions={<ApplyButton jobId={id} disabled={!accepting} />}
      />
      {!accepting && (
        <Alert color="gray" icon={<IconInfoCircle />} mb="lg">
          {job.status === "Closed" ? "Tin đã đóng, không nhận hồ sơ mới." : "Tin đã hết hạn nộp hồ sơ."}
        </Alert>
      )}
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Card withBorder padding="lg">
            <Stack gap="lg">
              <div>
                <Title order={4} mb="xs">
                  Mô tả công việc
                </Title>
                <Paragraphs>{job.description}</Paragraphs>
              </div>
              <div>
                <Title order={4} mb="xs">
                  Yêu cầu
                </Title>
                <Paragraphs>{job.requirements}</Paragraphs>
              </div>
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack gap="lg">
            <Card withBorder padding="lg">
              <Stack gap="sm">
                <InfoRow label="Mức lương">
                  <Text span c="indigo" fw={600} inherit>
                    {formatSalary(job)}
                  </Text>
                </InfoRow>
                <InfoRow label="Hình thức làm việc">{WORK_MODEL_LABELS[job.work_model] ?? job.work_model}</InfoRow>
                <InfoRow label="Loại hình">{EMPLOYMENT_TYPE_LABELS[job.employment_type] ?? job.employment_type}</InfoRow>
                <InfoRow label="Địa điểm">{job.province?.name}</InfoRow>
                <InfoRow label="Hạn nộp">{deadline || "Không giới hạn"}</InfoRow>
                <InfoRow label="Ngày đăng">{formatDate(job.created_at)}</InfoRow>
                {job.skills.length > 0 && (
                  <div>
                    <Text size="sm" c="dimmed" mb={4}>
                      Kỹ năng
                    </Text>
                    <Group gap={6}>
                      {job.skills.map((skill) => (
                        <Badge
                          key={skill.id}
                          variant="light"
                          component={Link}
                          to={`/?skills=${encodeURIComponent(skill.slug)}`}
                          style={{ cursor: "pointer", textTransform: "none" }}
                        >
                          {skill.name}
                        </Badge>
                      ))}
                    </Group>
                  </div>
                )}
              </Stack>
            </Card>
            <CompanyCard job={job} company={company.data} />
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
