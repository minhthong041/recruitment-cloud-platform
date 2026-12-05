import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { setTokenProvider, setUnauthorizedHandler } from "../api/client.js";
import { isMockMode, ROLE_LABELS } from "./mode.js";

const STORAGE_KEY = "rcp.mockUser";

const AuthContext = createContext(null);

function readStoredUser() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Cung cấp thông tin đăng nhập cho toàn app.
 * `user` có dạng claims của ID token Cognito (sub, email, name, cognito:groups) để Đợt 2
 * chỉ cần thay nguồn dữ liệu (Cognito) mà không phải sửa các trang.
 */
export function AuthProvider({ children }) {
  const isMock = isMockMode();
  const [user, setUser] = useState(readStoredUser);

  const logout = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    setUser(null);
  }, []);

  const loginAs = useCallback(
    (role) => {
      if (!isMock) return;
      const mockUser = {
        sub: `mock-${role}`,
        email: `${role}@example.com`,
        name: `${ROLE_LABELS[role] ?? role} (thử)`,
        "cognito:groups": [role],
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(mockUser));
      setUser(mockUser);
    },
    [isMock],
  );

  useEffect(() => {
    // TODO (Đợt 2): trả ID token của Cognito. Chế độ giả lập không có token thật.
    setTokenProvider(() => null);
    setUnauthorizedHandler(logout);
    return () => {
      setTokenProvider(null);
      setUnauthorizedHandler(null);
    };
  }, [logout]);

  const value = useMemo(() => {
    const role = user?.["cognito:groups"]?.[0] ?? null;
    return { user, role, isAuthenticated: Boolean(user), isMock, loginAs, logout };
  }, [user, isMock, loginAs, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth phải dùng bên trong <AuthProvider>");
  return value;
}
