import { Navigate, Outlet, useLocation } from "react-router";
import ForbiddenPage from "../pages/ForbiddenPage.jsx";
import { useAuth } from "./AuthProvider.jsx";

/**
 * Chặn nhóm route: khách về /login (nhớ trang định vào), sai vai trò thì báo không có quyền.
 * Không truyền `role` thì chỉ cần đã đăng nhập (vai trò nào cũng được).
 */
export function RequireRole({ role }) {
  const { isAuthenticated, role: currentRole } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (role && currentRole !== role) {
    return <ForbiddenPage />;
  }
  return <Outlet />;
}
