import { apiGet, apiPatch, apiPost } from "./client.js";

/** Notification Service (Lambda sau API Gateway), hợp đồng: docs/openapi/notification-service.yaml. */
const BASE = "/api/notifications";

/** Sự kiện trên `window` khi người dùng vừa đánh dấu đã đọc: chuông cập nhật số ngay, không chờ lần hỏi kế tiếp. */
export const NOTIFICATIONS_CHANGED = "rcp:notifications-changed";

export function notifyNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

/** Số thông báo chưa đọc. Phản hồi không đúng dạng (ví dụ chạy local không có Lambda) → 0. */
export async function fetchUnreadCount(signal) {
  const data = await apiGet(`${BASE}/unread-count`, { signal });
  return Number.isInteger(data?.count) && data.count > 0 ? data.count : 0;
}

/**
 * Một trang thông báo, mới nhất trước: { items, next_cursor }.
 * Chạy local (Vite proxy không có Lambda thông báo) phản hồi không phải JSON → trang rỗng thay vì lỗi.
 */
export async function listNotifications({ cursor, unreadOnly = false, limit = 20, signal } = {}) {
  const data = await apiGet(BASE, { query: { limit, cursor, unread_only: unreadOnly ? "true" : undefined }, signal });
  return { items: Array.isArray(data?.items) ? data.items : [], next_cursor: data?.next_cursor ?? null };
}

export function markNotificationRead(id) {
  return apiPatch(`${BASE}/${encodeURIComponent(id)}/read`);
}

export function markAllNotificationsRead() {
  return apiPost(`${BASE}/read-all`);
}
