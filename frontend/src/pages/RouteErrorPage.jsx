import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { useEffect } from "react";
import { Link, useRouteError } from "react-router";

/**
 * Trang lỗi của router: trang ném lỗi khi render, hoặc không tải được chunk của trang (mất mạng, hay đã tải lại
 * một lần mà vẫn lỗi, xem utils/chunkReload.js). Import tĩnh trong router.jsx để vẫn hiện được khi mạng hỏng.
 */
export function RouteErrorPage({ reload = () => window.location.reload() }) {
  const error = useRouteError();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <Stack align="center" gap="sm" py="xl">
      <Title order={2}>Không mở được trang</Title>
      <Text c="dimmed" ta="center">
        Kiểm tra kết nối mạng rồi tải lại trang.
      </Text>
      <Group>
        <Button onClick={reload}>Tải lại</Button>
        <Button component={Link} to="/" variant="light" reloadDocument>
          Về trang chủ
        </Button>
      </Group>
    </Stack>
  );
}
