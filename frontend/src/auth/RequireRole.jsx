import { Text } from "@mantine/core";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./AuthProvider.jsx";

/** Chặn nhóm route theo vai trò: khách về /login (nhớ trang định vào), sai vai trò thì báo không có quyền. */
export function RequireRole({ role }) {
  const { isAuthenticated, role: currentRole } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (currentRole !== role) {
    return <Text>Bạn không có quyền xem trang này.</Text>;
  }
  return <Outlet />;
}
