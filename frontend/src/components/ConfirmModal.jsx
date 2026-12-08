import { Button, Group, Modal, Text } from "@mantine/core";

/** Hộp xác nhận (thay cho window.confirm). `onConfirm` có thể là async: nút hiện loading tới khi xong. */
export function ConfirmModal({ opened, title, message, confirmLabel = "Xác nhận", color = "red", loading, onConfirm, onClose }) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered>
      <Text size="sm">{message}</Text>
      <Group justify="flex-end" mt="lg">
        <Button variant="default" onClick={onClose} disabled={loading}>
          Hủy
        </Button>
        <Button color={color} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </Group>
    </Modal>
  );
}
