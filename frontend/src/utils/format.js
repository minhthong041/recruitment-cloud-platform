/** "2026-12-07" hoặc ISO datetime → "07/12/2026"; null/không hợp lệ → "". */
export function formatDate(value) {
  if (!value) return "";
  // Chuỗi ngày thuần (không giờ) đọc theo giờ địa phương, tránh lệch một ngày ở múi giờ âm.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** ISO datetime → "07/12/2026 14:05". */
export function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${formatDate(value)} ${time}`;
}

/** Chuỗi trống (sau khi bỏ khoảng trắng) → null, để API nhận null thay vì "" (DRF từ chối chuỗi rỗng). */
export function blankToNull(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value.trim() === "" ? null : value.trim();
  return value;
}

/** Chỉ nhận link http(s); giá trị khác (ví dụ `javascript:`) → null, để không gắn vào href. */
export function safeHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : null;
}
