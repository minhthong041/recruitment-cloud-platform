import { Group, Stack, Text, Title } from "@mantine/core";

/** Tiêu đề trang + mô tả + vùng nút hành động bên phải. */
export function PageHeader({ title, description, actions }) {
  return (
    <Group justify="space-between" align="flex-start" mb="lg" wrap="wrap">
      <Stack gap={4}>
        <Title order={2}>{title}</Title>
        {description && <Text c="dimmed">{description}</Text>}
      </Stack>
      {actions && <Group gap="sm">{actions}</Group>}
    </Group>
  );
}
