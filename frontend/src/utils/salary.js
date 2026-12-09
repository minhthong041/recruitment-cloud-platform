const MILLION = 1_000_000;

function money(value) {
  return Number(value).toLocaleString("vi-VN");
}

function millions(value) {
  return (Number(value) / MILLION).toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

/**
 * Mức lương của tin (JobSummary/JobDetail): "20.000.000 – 30.000.000 VND".
 * `short`: VND rút gọn theo triệu ("20 – 30 triệu", "Từ 15 triệu"), tiền tệ khác giữ đầy đủ.
 */
export function formatSalary({ salary_min, salary_max, currency } = {}, { short = false } = {}) {
  if (!salary_min && !salary_max) return "Thỏa thuận";
  if (short && currency === "VND") {
    if (salary_min && salary_max) return `${millions(salary_min)} – ${millions(salary_max)} triệu`;
    return salary_min ? `Từ ${millions(salary_min)} triệu` : `Đến ${millions(salary_max)} triệu`;
  }
  const unit = currency ? ` ${currency}` : "";
  if (salary_min && salary_max) return `${money(salary_min)} – ${money(salary_max)}${unit}`;
  return salary_min ? `Từ ${money(salary_min)}${unit}` : `Đến ${money(salary_max)}${unit}`;
}
