import { Badge, Button, Card, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import { notifications as toast } from "@mantine/notifications";
import { IconChecks } from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notifyNotificationsChanged,
} from "../api/notifications.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { formatDateTime } from "../utils/format.js";

const PAGE_SIZE = 20;
const FILTERS = [
  { value: "all", label: "Tất cả" },
  { value: "unread", label: "Chưa đọc" },
];

/**
 * Chỉ đi theo đường dẫn nội bộ của frontend (bắt đầu bằng một dấu "/").
 * Chặn `//host` và `/\host`: trình duyệt hiểu cả hai là sang domain khác.
 */
function internalLink(link) {
  return typeof link === "string" && /^\/(?![/\\])/.test(link) ? link : null;
}

function NotificationItem({ item, onOpen }) {
  return (
    <Card
      withBorder
      padding="md"
      radius="md"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(item);
        }
      }}
      aria-label={item.is_read ? item.title : `${item.title} (chưa đọc)`}
      style={{ cursor: "pointer" }}
      bg={item.is_read ? undefined : "peacock.0"}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <Stack gap={4} style={{ minWidth: 0 }}>
          <Group gap="xs" wrap="nowrap">
            {!item.is_read && <Badge size="xs" color="red" circle aria-hidden />}
            <Text fw={item.is_read ? 500 : 700}>{item.title}</Text>
          </Group>
          <Text size="sm" c="gray.7" style={{ overflowWrap: "anywhere" }}>
            {item.content}
          </Text>
        </Stack>
        <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
          {formatDateTime(item.created_at)}
        </Text>
      </Group>
    </Card>
  );
}

/** Thông báo của tôi (ứng viên và nhà tuyển dụng), mới nhất trước; bấm vào để đánh dấu đã đọc và mở trang liên quan. */
export default function NotificationsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const unreadOnly = filter === "unread";
  const { data, error, loading, reload, setData } = useApiData(
    (signal) => listNotifications({ unreadOnly, limit: PAGE_SIZE, signal }),
    [unreadOnly],
  );

  function replaceItem(updated) {
    setData((prev) => prev && { ...prev, items: prev.items.map((item) => (item.id === updated.id ? updated : item)) });
  }

  async function open(item) {
    if (!item.is_read) {
      try {
        replaceItem(await markNotificationRead(item.id));
        notifyNotificationsChanged();
      } catch {
        // Không đánh dấu được vẫn cho mở trang liên quan; lần sau thử lại.
      }
    }
    const link = internalLink(item.link);
    if (link) navigate(link);
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = await listNotifications({ unreadOnly, limit: PAGE_SIZE, cursor: data.next_cursor });
      setData((prev) => ({ items: [...prev.items, ...next.items], next_cursor: next.next_cursor }));
    } catch (err) {
      toast.show({ color: "red", message: err.message });
    } finally {
      setLoadingMore(false);
    }
  }

  async function markAll() {
    setMarkingAll(true);
    try {
      const { updated } = await markAllNotificationsRead();
      notifyNotificationsChanged();
      toast.show({ color: "green", message: updated > 0 ? `Đã đánh dấu ${updated} thông báo là đã đọc.` : "Không còn thông báo chưa đọc." });
      reload();
    } catch (err) {
      toast.show({ color: "red", message: err.message });
    } finally {
      setMarkingAll(false);
    }
  }

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.items.length === 0) {
    content = (
      <EmptyState
        title={unreadOnly ? "Không có thông báo chưa đọc" : "Chưa có thông báo nào"}
        description="Thông báo về hồ sơ ứng tuyển sẽ hiện ở đây."
      />
    );
  } else {
    content = (
      <Stack gap="sm">
        {data.items.map((item) => (
          <NotificationItem key={item.id} item={item} onOpen={open} />
        ))}
        {data.next_cursor && (
          <Group justify="center">
            <Button variant="default" onClick={loadMore} loading={loadingMore}>
              Xem thêm
            </Button>
          </Group>
        )}
      </Stack>
    );
  }

  return (
    <>
      <PageHeader
        title="Thông báo"
        description="Thông báo về hồ sơ ứng tuyển, mới nhất trước."
        actions={
          <Button variant="light" leftSection={<IconChecks size={16} />} onClick={markAll} loading={markingAll}>
            Đánh dấu tất cả đã đọc
          </Button>
        }
      />
      <SegmentedControl data={FILTERS} value={filter} onChange={setFilter} mb="md" aria-label="Lọc thông báo" />
      {content}
    </>
  );
}
