import { Badge, Card, Group, Text } from "@mantine/core";
import { IconTools } from "@tabler/icons-react";
import { PageHeader } from "./PageHeader.jsx";

/** Trang trống của khung frontend: nội dung thật làm ở Đợt 2 bởi người phụ trách. */
export function PlaceholderPage({ title, description, owner }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Card withBorder padding="xl">
        <Group gap="sm">
          <IconTools size={20} stroke={1.5} />
          <Badge variant="light">Đang xây dựng</Badge>
          {owner && <Text size="sm" c="dimmed">Phụ trách: {owner}</Text>}
        </Group>
      </Card>
    </>
  );
}
