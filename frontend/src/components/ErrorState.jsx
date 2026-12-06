import { Alert, Button } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";

/** Hiện lỗi khi tải dữ liệu; `error` thường là ApiError từ api/client.js. */
export function ErrorState({ error, onRetry }) {
  return (
    <Alert color="red" icon={<IconAlertCircle />} title="Không tải được dữ liệu">
      {error?.message ?? "Đã có lỗi xảy ra."}
      {onRetry && (
        <Button variant="light" color="red" size="xs" mt="sm" display="block" onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </Alert>
  );
}
