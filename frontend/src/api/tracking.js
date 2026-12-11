import { useCallback } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { apiPost } from "./client.js";

/**
 * Ghi hành vi của ứng viên cho Recommendation Service (POST /api/recommendations/events).
 * Kiểu "fire-and-forget": không chờ, lỗi bị bỏ qua để không ảnh hưởng người dùng.
 * `eventType`: VIEW | CLICK | APPLY; `source`: search | recommendation | job_detail.
 */
export function trackJobEvent(jobId, eventType, source) {
  if (!jobId) return;
  apiPost("/api/recommendations/events", { job_id: jobId, event_type: eventType, source: source ?? null }).catch(() => {});
}

/** Hàm ghi hành vi, chỉ gửi khi người dùng là ứng viên (API chỉ nhận group `candidate`). */
export function useJobTracking() {
  const { isAuthenticated, role } = useAuth();
  const enabled = isAuthenticated && role === ROLES.CANDIDATE;
  return useCallback(
    (jobId, eventType, source) => {
      if (enabled) trackJobEvent(jobId, eventType, source);
    },
    [enabled],
  );
}
