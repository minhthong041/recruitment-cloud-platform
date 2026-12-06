import { Badge, Card, Group, Stack, Text } from "@mantine/core";
import { IconMapPin } from "@tabler/icons-react";
import { Link } from "react-router";

const EMPLOYMENT_TYPES = { FullTime: "Toàn thời gian", PartTime: "Bán thời gian", Internship: "Thực tập" };
const WORK_MODELS = { onsite: "Tại văn phòng", remote: "Từ xa", hybrid: "Kết hợp" };

function formatMoney(value) {
  return Number(value).toLocaleString("vi-VN");
}

export function formatSalary({ salary_min, salary_max, currency }) {
  const unit = currency ?? "";
  if (salary_min && salary_max) return `${formatMoney(salary_min)} – ${formatMoney(salary_max)} ${unit}`.trim();
  if (salary_min) return `Từ ${formatMoney(salary_min)} ${unit}`.trim();
  if (salary_max) return `Đến ${formatMoney(salary_max)} ${unit}`.trim();
  return "Thỏa thuận";
}

/** Thẻ tin tuyển dụng; `job` theo schema JobSummary trong docs/openapi/job-service.yaml. */
export function JobCard({ job }) {
  return (
    <Card withBorder padding="lg" component={Link} to={`/jobs/${job.id}`}>
      <Stack gap="xs">
        <Text fw={600} size="lg">{job.title}</Text>
        <Text c="dimmed">{job.company_name}</Text>
        <Group gap="xs">
          <IconMapPin size={16} stroke={1.5} />
          <Text size="sm">{job.province?.name}</Text>
        </Group>
        <Text fw={500} c="indigo">{formatSalary(job)}</Text>
        <Group gap="xs">
          <Badge variant="light">{EMPLOYMENT_TYPES[job.employment_type] ?? job.employment_type}</Badge>
          <Badge variant="outline">{WORK_MODELS[job.work_model] ?? job.work_model}</Badge>
        </Group>
      </Stack>
    </Card>
  );
}
