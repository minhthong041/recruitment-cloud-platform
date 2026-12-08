/** Nhãn tiếng Việt cho giá trị enum của tin tuyển dụng (docs/openapi/job-service.yaml). */
export const EMPLOYMENT_TYPE_LABELS = { FullTime: "Toàn thời gian", PartTime: "Bán thời gian", Internship: "Thực tập" };
export const WORK_MODEL_LABELS = { onsite: "Tại văn phòng", remote: "Từ xa", hybrid: "Kết hợp" };

/** Hôm nay theo giờ Việt Nam dạng YYYY-MM-DD: Job Service tính quá hạn theo giờ Việt Nam. */
export function todayInVietnam(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(now);
}

/** Tin còn nhận hồ sơ: `Open` và chưa quá hạn (`deadline` trống hoặc >= hôm nay), giống điều kiện của Application Service. */
export function isAcceptingApplications(job, now = new Date()) {
  if (!job || job.status !== "Open") return false;
  return !job.deadline || job.deadline >= todayInVietnam(now);
}
