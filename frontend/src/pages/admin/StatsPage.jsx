import { Anchor, Button, Card, Divider, Group, Progress, SimpleGrid, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconBriefcase, IconFiles, IconRefresh, IconUsers } from "@tabler/icons-react";
import { Link } from "react-router";
import { apiGet } from "../../api/client.js";
import { ROLE_LABELS } from "../../auth/mode.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";

const panels = [
  {
    title: "Tài khoản", path: "/api/users/stats", icon: IconUsers, color: "peacock",
    group: "by_role", keys: ["candidate", "employer", "admin"],
  },
  {
    title: "Tin tuyển dụng", path: "/api/jobs/stats", icon: IconBriefcase, color: "indigo",
    group: "by_status", keys: ["Open", "Pending", "Closed", "Draft", "Removed"],
  },
  {
    title: "Hồ sơ ứng tuyển", path: "/api/applications/stats", icon: IconFiles, color: "violet",
    group: "by_status", keys: ["Pending", "Reviewed", "Interviewing", "Approved", "Rejected"],
  },
];

const accountFields = [
  ["active", "Đang hoạt động"],
  ["locked", "Đã khóa"],
  ["new_last_7_days", "Mới trong 7 ngày qua"],
];

async function loadStats({ path, group, keys }, signal) {
  const data = await apiGet(path, { signal });
  const counts = [data?.total, ...keys.map((key) => data?.[group]?.[key])];
  if (group === "by_role") counts.push(...accountFields.map(([key]) => data?.[key]));
  if (!counts.every((value) => Number.isInteger(value) && value >= 0)) {
    throw new Error("Số liệu trả về chưa đầy đủ hoặc không hợp lệ.");
  }
  return data;
}

function StatsPanel({ panel }) {
  const { title, icon: Icon, color, group, keys } = panel;
  const { data, loading, error, reload } = useApiData((signal) => loadStats(panel, signal), [panel]);
  return (
    <Card component="section" aria-label={title} withBorder padding="lg">
      <Stack>
        <Group gap="sm">
          <ThemeIcon color={color} variant="light" size="lg"><Icon size={20} /></ThemeIcon>
          <Title order={3} size="lg">{title}</Title>
        </Group>
        {loading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> : (
          <>
            <Group align="baseline" gap="xs">
              <Text size="sm" c="dimmed">Tổng số</Text>
              <Text fw={700} fz={32} lh={1}>{data.total.toLocaleString("vi-VN")}</Text>
            </Group>
            <Divider />
            {keys.map((key) => {
              const count = data[group][key];
              return (
                <Stack key={key} gap={6}>
                  <Group justify="space-between">
                    {group === "by_role" ? <Text size="sm">{ROLE_LABELS[key]}</Text> : <StatusBadge job={panel.path === "/api/jobs/stats"} status={key} />}
                    <Text size="sm" fw={600}>{count.toLocaleString("vi-VN")}</Text>
                  </Group>
                  <Progress aria-hidden="true" size="sm" color={color} value={data.total ? count / data.total * 100 : 0} />
                </Stack>
              );
            })}
            {group === "by_role" && (
              <Stack gap="xs">
                <Divider />
                {accountFields.map(([key, label]) => (
                  <Group key={key} justify="space-between">
                    <Text size="sm">{label}</Text>
                    <Text size="sm" fw={600}>{data[key].toLocaleString("vi-VN")}</Text>
                  </Group>
                ))}
              </Stack>
            )}
            <Button mt="auto" variant="subtle" color={color} leftSection={<IconRefresh size={16} />}
              onClick={reload} aria-label={`Làm mới ${title.toLowerCase()}`}>
              Làm mới
            </Button>
          </>
        )}
      </Stack>
    </Card>
  );
}

export default function StatsPage() {
  return (
    <Stack>
      <Anchor component={Link} to="/admin" size="sm">Khu vực quản trị</Anchor>
      <PageHeader title="Thống kê" description="Số tài khoản theo vai trò, tin tuyển dụng và hồ sơ theo trạng thái." />
      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="lg">
        {panels.map((panel) => <StatsPanel key={panel.path} panel={panel} />)}
      </SimpleGrid>
    </Stack>
  );
}
