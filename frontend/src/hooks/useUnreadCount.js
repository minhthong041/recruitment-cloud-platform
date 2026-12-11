import { useEffect, useState } from "react";
import { fetchUnreadCount, NOTIFICATIONS_CHANGED } from "../api/notifications.js";

export const POLL_INTERVAL_MS = 30_000;

/**
 * Số thông báo chưa đọc cho chuông: hỏi lại mỗi 30 giây khi tab đang mở, hỏi ngay khi quay lại tab
 * và khi trang Thông báo vừa đánh dấu đã đọc. Lỗi mạng/API bị bỏ qua, giữ số cũ.
 */
export function useUnreadCount(enabled) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setCount(0);
      return undefined;
    }
    let controller = null;
    let stopped = false;

    async function refresh() {
      controller?.abort();
      controller = new AbortController();
      try {
        const value = await fetchUnreadCount(controller.signal);
        if (!stopped) setCount(value);
      } catch {
        // Chuông chỉ là phần phụ: không báo lỗi, lần hỏi sau sẽ thử lại.
      }
    }

    function refreshIfVisible() {
      if (document.visibilityState === "visible") refresh();
    }

    refresh();
    const timer = setInterval(refreshIfVisible, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
    };
  }, [enabled]);

  return count;
}
