import { ROLES } from "./mode.js";

const DEFAULT_PATHS = {
  [ROLES.ADMIN]: "/admin",
  [ROLES.CANDIDATE]: "/candidate/profile",
  [ROLES.EMPLOYER]: "/employer/jobs",
};

/** Trang quay lại sau đăng nhập: giữ cả ?query và #hash; bỏ qua nếu trang đó thuộc vai trò khác. */
export function targetAfterLogin(from, role) {
  const area = from?.pathname?.match(/^\/(candidate|employer)(\/|$)/)?.[1];
  if (!from || (area && area !== role)) return DEFAULT_PATHS[role] ?? "/";
  return `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`;
}
