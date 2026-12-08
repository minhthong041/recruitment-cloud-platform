import { Navigate, Outlet, useLocation } from "react-router";
import { LoadingState } from "../components/LoadingState.jsx";
import ForbiddenPage from "../pages/ForbiddenPage.jsx";
import { useAuth } from "./AuthProvider.jsx";

/**
 * Chặn nhóm route: khách về /login (nhớ trang định vào), sai vai trò thì báo không có quyền.
 * Không truyền `role` thì chỉ cần đã đăng nhập (vai trò nào cũng được).
 */
export function RequireRole({ role }) {
  const { isAuthenticated, initializing, role: currentRole } = useAuth();
  const location = useLocation();

  // F5 ở chế độ Cognito: chờ đọc xong phiên rồi mới quyết định, tránh đẩy nhầm về /login.
  if (initializing) return <LoadingState />;

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (role && currentRole !== role) {
    return <ForbiddenPage />;
  }
  return <Outlet />;
}
