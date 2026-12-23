import { Button, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";

export default function ForbiddenPage() {
  return (
    <Stack align="center" gap="sm" py="xl">
      <Text fw={700} c="dimmed">403</Text>
      <Title order={2}>Không có quyền truy cập</Title>
      <Text c="dimmed">Bạn không có quyền xem trang này.</Text>
      <Button component={Link} to="/" variant="light">
        Về trang chủ
      </Button>
    </Stack>
  );
}
