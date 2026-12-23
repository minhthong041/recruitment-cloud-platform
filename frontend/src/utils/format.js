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

// Giờ Việt Nam cố định UTC+7 (không có giờ mùa hè); lịch phỏng vấn luôn hiển thị theo múi giờ này.
export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** ISO datetime (UTC) → "Thứ Hai, 28/12/2026 09:00" theo giờ VN, bất kể múi giờ của máy. */
export function formatVnDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("vi-VN", {
      timeZone: VN_TIME_ZONE,
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const weekday = parts.weekday.charAt(0).toUpperCase() + parts.weekday.slice(1);
  return `${weekday}, ${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** ISO datetime → giá trị ô `datetime-local` ("2026-12-28T09:00") theo giờ VN; không hợp lệ → "". */
export function toVnInputValue(value) {
  if (!value) return "";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "";
  return new Date(time + VN_OFFSET_MS).toISOString().slice(0, 16);
}

/** Giá trị ô `datetime-local` (hiểu là giờ VN) → ISO có múi giờ "2026-12-28T09:00:00+07:00"; sai → null. */
export function fromVnInputValue(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const iso = `${value}:00+07:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}
