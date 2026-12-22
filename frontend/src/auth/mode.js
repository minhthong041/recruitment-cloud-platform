export const ROLES = { CANDIDATE: "candidate", EMPLOYER: "employer", ADMIN: "admin" };

export const ROLE_LABELS = { candidate: "Ứng viên", employer: "Nhà tuyển dụng", admin: "Quản trị viên" };

/**
 * Chế độ đăng nhập giả lập (chọn vai trò, không cần Cognito):
 * bật khi VITE_AUTH_MODE=mock, hoặc khi chạy dev mà không đặt VITE_AUTH_MODE.
 * Bản build (npm run build) mặc định là cognito, nên không lộ nút "Vào thử".
 */
export function isMockMode(env = import.meta.env) {
  if (env.VITE_AUTH_MODE) return env.VITE_AUTH_MODE === "mock";
  return Boolean(env.DEV);
}
