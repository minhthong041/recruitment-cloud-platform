import { Avatar, Badge, Card, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconClock, IconMapPin } from "@tabler/icons-react";
import { Link } from "react-router";
import { mediaUrl } from "../api/uploads.js";
import { daysUntilDeadline, isNewJob } from "../utils/jobs.js";
import { formatSalary } from "../utils/salary.js";
import classes from "./JobCard.module.css";

export { formatSalary } from "../utils/salary.js";

const MAX_SKILLS = 3;

function deadlineText(days) {
  if (days === null) return null;
  return days <= 0 ? "Hạn nộp hôm nay" : `Còn ${days} ngày`;
}

function InfoBadge({ icon: Icon, children }) {
  return (
    <Badge variant="light" color="gray" radius="sm" tt="none" fw={500} leftSection={<Icon size={12} stroke={1.8} />}>
      {children}
    </Badge>
  );
}

/**
 * Thẻ tin tuyển dụng gọn: logo, tên việc, công ty, lương (cam), nơi làm, hạn nộp, tối đa 3 kỹ năng.
 * Cả thẻ là link tới trang chi tiết. `job` theo schema JobSummary trong docs/openapi/job-service.yaml.
 * `onClick` (không bắt buộc) được gọi khi bấm thẻ, ví dụ để ghi hành vi CLICK.
 */
export function JobCard({ job, onClick }) {
  const skills = job.skills ?? [];
  const extraSkills = skills.length - MAX_SKILLS;
  const deadline = deadlineText(daysUntilDeadline(job.deadline));
  return (
    <Card withBorder padding="md" radius="md" component={Link} to={`/jobs/${job.id}`} className={classes.card} onClick={onClick}>
      <Stack gap="sm" h="100%">
        <Group wrap="nowrap" align="flex-start" gap="sm">
          <Avatar
            src={mediaUrl(job.company_logo_key)}
            name={job.company_name}
            color="initials"
            radius="md"
            size={44}
            className={classes.logo}
          />
          <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
            <Group gap={6} wrap="nowrap" align="flex-start">
              <Text fw={700} lh={1.35} lineClamp={2} className={classes.title} style={{ overflowWrap: "anywhere" }}>
                {job.title}
              </Text>
              {isNewJob(job.created_at) && (
                <Badge size="xs" variant="light" style={{ flexShrink: 0 }} mt={3}>
                  Tin mới
                </Badge>
              )}
            </Group>
            <Text size="sm" c="gray.7" lineClamp={1}>
              {job.company_name}
            </Text>
          </Stack>
        </Group>
        <Group gap={6}>
          <Badge color="orange" variant="light" radius="sm" tt="none" fw={700} c="orange.9">
            {formatSalary(job, { short: true })}
          </Badge>
          {job.province?.name && <InfoBadge icon={IconMapPin}>{job.province.name}</InfoBadge>}
          {deadline && <InfoBadge icon={IconClock}>{deadline}</InfoBadge>}
        </Group>
        {skills.length > 0 && (
          <Group gap={6} mt="auto">
            {skills.slice(0, MAX_SKILLS).map((skill) => (
              <Badge key={skill.id} variant="default" radius="sm" tt="none" fw={500} size="sm">
                {skill.name}
              </Badge>
            ))}
            {extraSkills > 0 && (
              <Badge variant="default" radius="sm" tt="none" fw={500} size="sm">
                +{extraSkills}
              </Badge>
            )}
          </Group>
        )}
      </Stack>
    </Card>
  );
}

/** Lưới thẻ việc làm: 2 cột trên màn hình rộng, 1 cột trên điện thoại. `onJobClick(job)` khi bấm một thẻ. */
export function JobGrid({ jobs, onJobClick }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
      {jobs.map((job) => (
        <JobCard key={job.id} job={job} onClick={onJobClick ? () => onJobClick(job) : undefined} />
      ))}
    </SimpleGrid>
  );
}
