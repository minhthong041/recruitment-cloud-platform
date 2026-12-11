import { Alert, Anchor, Avatar, Badge, Button, Card, Grid, Group, SimpleGrid, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconArrowLeft, IconCalendarTime, IconCash, IconInfoCircle, IconMapPin } from "@tabler/icons-react";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { apiGet } from "../api/client.js";
import { useJobTracking } from "../api/tracking.js";
import { mediaUrl } from "../api/uploads.js";
import { ApplyButton } from "../components/ApplyButton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { SalaryText } from "../components/SalaryText.jsx";
import { SectionTitle } from "../components/SectionTitle.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { formatDate } from "../utils/format.js";
import { daysUntilDeadline, EMPLOYMENT_TYPE_LABELS, isAcceptingApplications, WORK_MODEL_LABELS } from "../utils/jobs.js";

const DEFAULT_TITLE = "Chi tiết tin tuyển dụng";

/** Văn bản nhiều dòng do nhà tuyển dụng nhập: giữ xuống dòng. */
function Paragraphs({ children }) {
  return <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</Text>;
}

function BackLink() {
  return (
    <Button component={Link} to="/jobs" variant="subtle" leftSection={<IconArrowLeft size={16} />} px={0} mb="xs">
      Danh sách việc làm
    </Button>
  );
}

/** Một ô trong khối tóm tắt: biểu tượng tròn, nhãn mờ, giá trị. */
function Stat({ icon: Icon, label, children }) {
  return (
    <Group gap="sm" wrap="nowrap" align="center">
      <ThemeIcon variant="light" radius="xl" size="lg">
        <Icon size={20} stroke={1.6} />
      </ThemeIcon>
      <Stack gap={0} style={{ minWidth: 0 }}>
        <Text size="xs" c="dimmed">
          {label}
        </Text>
        {children}
      </Stack>
    </Group>
  );
}

function deadlineText(job) {
  const days = daysUntilDeadline(job.deadline);
  if (days === null) return "Không giới hạn";
  if (days < 0) return formatDate(job.deadline);
  return days === 0 ? "Hạn nộp hôm nay" : `Còn ${days} ngày`;
}

function InfoRow({ label, children }) {
  return (
    <Group justify="space-between" gap="sm" wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={500} ta="right">
        {children}
      </Text>
    </Group>
  );
}

function CompanyCard({ job, company, openCount }) {
  const name = company?.company_name ?? job.company_name;
  const logoKey = company ? company.logo_key : job.company_logo_key;
  return (
    <Card withBorder padding="lg" radius="md">
      <Stack gap="md">
        <Group gap="sm" wrap="nowrap">
          <Avatar src={mediaUrl(logoKey)} name={name} color="initials" radius="md" size={56} />
          <Stack gap={2} style={{ minWidth: 0 }}>
            <Text fw={700} lineClamp={2}>
              {name}
            </Text>
            {openCount != null && (
              <Text size="sm" c="dimmed">
                {openCount.toLocaleString("vi-VN")} tin đang tuyển
              </Text>
            )}
          </Stack>
        </Group>
        <Button component={Link} to={`/companies/${job.employer_id}`} variant="light" fullWidth>
          Xem công ty
        </Button>
      </Stack>
    </Card>
  );
}

/** Chi tiết tin (công khai): khối tóm tắt có nút nộp hồ sơ (ApplyButton của B), nội dung tin, thẻ công ty, thông tin chung. */
export default function JobDetailPage() {
  const { id } = useParams();
  const { data: job, error, loading, reload } = useApiData((signal) => apiGet(`/api/jobs/${id}`, { signal }), [id]);
  const employerId = job?.employer_id;
  const track = useJobTracking();
  const viewedJobId = job?.id;
  // VIEW một lần mỗi lần mở tin (backend còn bỏ qua VIEW trùng trong 5 phút).
  useEffect(() => {
    if (viewedJobId) track(viewedJobId, "VIEW", "job_detail");
  }, [viewedJobId, track]);
  // Hồ sơ công ty và số tin chỉ để hiện thêm; lỗi thì dùng tên/logo trong tin và ẩn số tin.
  const company = useApiData(
    (signal) => (employerId ? apiGet(`/api/users/${employerId}/company-profile`, { signal }) : Promise.resolve(null)),
    [employerId],
  );
  const openJobs = useApiData(
    (signal) =>
      employerId
        ? apiGet("/api/jobs", { query: { employer_id: employerId, page_size: 1 }, signal }).then((data) => data.count)
        : Promise.resolve(null),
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

  return (
    <>
      <BackLink />
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack gap="lg">
            <Card withBorder padding="lg" radius="md">
              <Stack gap="md">
                <Stack gap={4}>
                  <Title order={2} style={{ overflowWrap: "anywhere" }}>
                    {job.title}
                  </Title>
                  <Anchor component={Link} to={`/companies/${job.employer_id}`} c="gray.7">
                    {job.company_name}
                  </Anchor>
                </Stack>
                <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
                  <Stat icon={IconCash} label="Mức lương">
                    <SalaryText job={job} size="sm" />
                  </Stat>
                  <Stat icon={IconMapPin} label="Địa điểm">
                    <Text size="sm" fw={600}>
                      {job.province?.name}
                    </Text>
                  </Stat>
                  <Stat icon={IconCalendarTime} label="Hạn nộp">
                    <Text size="sm" fw={600}>
                      {deadlineText(job)}
                    </Text>
                  </Stat>
                </SimpleGrid>
                {!accepting && (
                  <Alert color="gray" icon={<IconInfoCircle />}>
                    {job.status === "Closed" ? "Tin đã đóng, không nhận hồ sơ mới." : "Tin đã hết hạn nộp hồ sơ."}
                  </Alert>
                )}
                <ApplyButton jobId={id} disabled={!accepting} size="md" fullWidth />
              </Stack>
            </Card>

            <Card withBorder padding="lg" radius="md">
              <Stack gap="lg">
                <div>
                  <SectionTitle>Mô tả công việc</SectionTitle>
                  <Paragraphs>{job.description}</Paragraphs>
                </div>
                <div>
                  <SectionTitle>Yêu cầu</SectionTitle>
                  <Paragraphs>{job.requirements}</Paragraphs>
                </div>
                {job.skills.length > 0 && (
                  <div>
                    <SectionTitle>Kỹ năng</SectionTitle>
                    <Group gap={6}>
                      {job.skills.map((skill) => (
                        <Badge
                          key={skill.id}
                          variant="light"
                          radius="sm"
                          tt="none"
                          component={Link}
                          to={`/jobs?skills=${encodeURIComponent(skill.slug)}`}
                          style={{ cursor: "pointer" }}
                        >
                          {skill.name}
                        </Badge>
                      ))}
                    </Group>
                  </div>
                )}
              </Stack>
            </Card>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack gap="lg">
            <CompanyCard job={job} company={company.data} openCount={openJobs.error ? null : openJobs.data} />
            <Card withBorder padding="lg" radius="md">
              <Text fw={700} mb="sm">
                Thông tin chung
              </Text>
              <Stack gap="xs">
                <InfoRow label="Hình thức">{WORK_MODEL_LABELS[job.work_model] ?? job.work_model}</InfoRow>
                <InfoRow label="Loại hình">{EMPLOYMENT_TYPE_LABELS[job.employment_type] ?? job.employment_type}</InfoRow>
                <InfoRow label="Ngày đăng">{formatDate(job.created_at)}</InfoRow>
              </Stack>
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
