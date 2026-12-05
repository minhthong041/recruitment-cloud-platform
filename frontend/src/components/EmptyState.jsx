import { Stack, Text, ThemeIcon } from "@mantine/core";
import { IconInbox } from "@tabler/icons-react";

export function EmptyState({ title, description, action }) {
  return (
    <Stack align="center" gap="xs" py="xl">
      <ThemeIcon variant="light" size={48} radius="xl">
        <IconInbox size={26} stroke={1.5} />
      </ThemeIcon>
      <Text fw={600}>{title}</Text>
      {description && <Text c="dimmed" size="sm">{description}</Text>}
      {action}
    </Stack>
  );
}
