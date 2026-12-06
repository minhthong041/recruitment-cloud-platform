import { Button, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";

export default function NotFoundPage() {
  return (
    <Stack align="center" gap="sm" py="xl">
      <Title order={2}>Không tìm thấy trang</Title>
      <Text c="dimmed">Đường dẫn không tồn tại hoặc đã bị đổi.</Text>
      <Button component={Link} to="/" variant="light">
        Về trang chủ
      </Button>
    </Stack>
  );
}
