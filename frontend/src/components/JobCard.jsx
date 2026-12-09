import { Avatar, Badge, Box, Button, Card, Group, Stack, Text } from "@mantine/core";
import { IconCash, IconClock, IconMapPin, IconSparkles } from "@tabler/icons-react";
import { Link } from "react-router";
import { mediaUrl } from "../api/uploads.js";
import {
  daysUntilDeadline,
  EMPLOYMENT_TYPE_LABELS as EMPLOYMENT_TYPES,
  isNewJob,
  timeAgo,
  WORK_MODEL_LABELS as WORK_MODELS,
} from "../utils/jobs.js";

const MAX_SKILLS = 3;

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

function Deadline({ days }) {
  if (days === null) return null;
  return (
    <Group gap={6} wrap="nowrap">
      <IconClock size={16} stroke={1.5} />
      <Text size="sm">
        {days <= 0 ? (
          "Hạn nộp hôm nay"
        ) : (
          <>
            Còn{" "}
            <Text span fw={700}>
              {days}
            </Text>{" "}
            ngày để ứng tuyển
          </>
        )}
      </Text>
    </Group>
  );
}

/**
 * Thẻ tin tuyển dụng: logo bên trái, nền indigo nhạt của theme; bấm vào đâu trên thẻ cũng mở trang chi tiết.
 * `job` theo schema JobSummary trong docs/openapi/job-service.yaml.
 */
export function JobCard({ job }) {
  const skills = job.skills ?? [];
  const extraSkills = skills.length - MAX_SKILLS;
  const posted = timeAgo(job.created_at);
  return (
    <Card
      padding="md"
      bg="indigo.0"
      component={Link}
      to={`/jobs/${job.id}`}
      style={{ border: "1px solid var(--mantine-color-indigo-1)" }}
    >
      <Group wrap="nowrap" align="flex-start" gap="md">
        <Box
          p={6}
          bg="white"
          style={{ border: "1px solid var(--mantine-color-gray-3)", borderRadius: "var(--mantine-radius-md)", flexShrink: 0 }}
        >
          <Avatar src={mediaUrl(job.company_logo_key)} name={job.company_name} color="initials" radius="sm" size={84} />
        </Box>
        <Stack gap={6} style={{ minWidth: 0, flex: 1 }}>
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
            <Stack gap={6} style={{ minWidth: 0 }}>
              <Group gap={6}>
                {isNewJob(job.created_at) && (
                  <Badge leftSection={<IconSparkles size={12} />} tt="none">
                    Tin mới
                  </Badge>
                )}
                <Badge variant="outline" tt="none">
                  {EMPLOYMENT_TYPES[job.employment_type] ?? job.employment_type}
                </Badge>
                <Badge variant="outline" tt="none">
                  {WORK_MODELS[job.work_model] ?? job.work_model}
                </Badge>
              </Group>
              <Text fw={700} size="lg" lh={1.3} style={{ overflowWrap: "anywhere" }}>
                {job.title}
              </Text>
            </Stack>
            <Group gap={6} wrap="nowrap" c="indigo" style={{ flexShrink: 0 }}>
              <IconCash size={20} stroke={1.5} />
              <Text fw={700}>{formatSalary(job)}</Text>
            </Group>
          </Group>
          <Text c="dimmed" lineClamp={1}>
            {job.company_name}
          </Text>
          {posted && (
            <Text c="dimmed" size="sm">
              Đăng {posted}
            </Text>
          )}
          {skills.length > 0 && (
            <Group gap="xs">
              {skills.slice(0, MAX_SKILLS).map((skill) => (
                <Badge key={skill.id} variant="light" radius="xl" size="lg" tt="none" fw={500}>
                  {skill.name}
                </Badge>
              ))}
              {extraSkills > 0 && (
                <Badge variant="light" radius="xl" size="lg" tt="none" fw={500}>
                  {extraSkills}+
                </Badge>
              )}
            </Group>
          )}
          <Group justify="space-between" align="center" gap="md">
            <Group gap="lg">
              <Group gap={6} wrap="nowrap">
                <IconMapPin size={16} stroke={1.5} />
                <Text size="sm">{job.province?.name}</Text>
              </Group>
              <Deadline days={daysUntilDeadline(job.deadline)} />
            </Group>
            <Button component="span" size="compact-md">
              Xem chi tiết
            </Button>
          </Group>
        </Stack>
      </Group>
    </Card>
  );
}
