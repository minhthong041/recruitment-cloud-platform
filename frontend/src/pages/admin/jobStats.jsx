import { createContext, useContext } from "react";
import { useLocation } from "react-router";
import { apiGet } from "../../api/client.js";
import { useApiData } from "../../hooks/useApiData.js";

export const JOB_STATUSES = ["Pending", "Open", "Closed", "Draft", "Removed"];

/** Gọi API thống kê và kiểm tra đủ số: thiếu khóa thì báo lỗi thay vì hiện số sai. */
export async function loadStats({ path, group, keys, extra = [] }, signal) {
  const data = await apiGet(path, { signal });
  const counts = [data?.total, ...keys.map((key) => data?.[group]?.[key]), ...extra.map((key) => data?.[key])];
  if (!counts.every((value) => Number.isInteger(value) && value >= 0)) {
    throw new Error("Số liệu trả về chưa đầy đủ hoặc không hợp lệ.");
  }
  return data;
}

const JOB_STATS = { path: "/api/jobs/stats", group: "by_status", keys: JOB_STATUSES };
const JobStatsContext = createContext({ data: null, error: null, loading: false, reload: () => {} });

/** Số tin theo trạng thái, dùng chung cho menu bên, Tổng quan và Kiểm duyệt; tải lại mỗi khi chuyển trang quản trị. */
export function JobStatsProvider({ children }) {
  const { pathname } = useLocation();
  const stats = useApiData((signal) => loadStats(JOB_STATS, signal), [pathname]);
  return <JobStatsContext.Provider value={stats}>{children}</JobStatsContext.Provider>;
}

export const useJobStats = () => useContext(JobStatsContext);
