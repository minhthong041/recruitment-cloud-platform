import { formatDate } from "./format.js";

/** Nhãn tiếng Việt cho giá trị enum của tin tuyển dụng (docs/openapi/job-service.yaml). */
export const EMPLOYMENT_TYPE_LABELS = { FullTime: "Toàn thời gian", PartTime: "Bán thời gian", Internship: "Thực tập" };
export const WORK_MODEL_LABELS = { onsite: "Tại văn phòng", remote: "Từ xa", hybrid: "Kết hợp" };

/** Hôm nay theo giờ Việt Nam dạng YYYY-MM-DD: Job Service tính quá hạn theo giờ Việt Nam. */
export function todayInVietnam(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(now);
}

/** Số ngày từ hôm nay (giờ Việt Nam) tới `deadline` (YYYY-MM-DD); không có hạn hoặc sai định dạng → null. */
export function daysUntilDeadline(deadline, now = new Date()) {
  if (!deadline) return null;
  const days = (Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${todayInVietnam(now)}T00:00:00Z`)) / 86400000;
  return Number.isFinite(days) ? days : null;
}

const NEW_JOB_DAYS = 3;

/** ISO datetime → "20 phút trước", "3 giờ trước", "5 ngày trước"; từ 30 ngày trở lên → ngày dd/mm/yyyy; không hợp lệ → "". */
export function timeAgo(value, now = new Date()) {
  const time = Date.parse(value ?? "");
  if (Number.isNaN(time)) return "";
  const minutes = Math.max(0, Math.floor((now.getTime() - time) / 60000));
  if (minutes < 1) return "vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return formatDate(value);
}

/** Tin đăng trong vòng 3 ngày gần đây thì gắn nhãn "Tin mới". */
export function isNewJob(createdAt, now = new Date()) {
  const time = Date.parse(createdAt ?? "");
  return !Number.isNaN(time) && now.getTime() - time < NEW_JOB_DAYS * 86400000;
}

/** Tin còn nhận hồ sơ: `Open` và chưa quá hạn (`deadline` trống hoặc >= hôm nay), giống điều kiện của Application Service. */
export function isAcceptingApplications(job, now = new Date()) {
  if (!job || job.status !== "Open") return false;
  return !job.deadline || job.deadline >= todayInVietnam(now);
}
