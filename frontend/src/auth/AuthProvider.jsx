import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setIdentityHeadersProvider, setTokenProvider, setUnauthorizedHandler } from "../api/client.js";
import { isMockMode, ROLE_LABELS } from "./mode.js";

const STORAGE_KEY = "rcp.mockUser";

// sub cố định cho mỗi vai trò thử: service cần UUID, và dữ liệu tạo khi thử local còn giữ qua các lần đăng nhập.
export const MOCK_SUBS = {
  candidate: "00000000-0000-4000-8000-000000000001",
  employer: "00000000-0000-4000-8000-000000000002",
};

/** Header danh tính thay cho API Gateway khi chạy local ở chế độ giả lập (xem setIdentityHeadersProvider). */
export function mockIdentityHeaders(user) {
  const role = user?.["cognito:groups"]?.[0];
  if (!MOCK_SUBS[role]) return null;
  return { "x-user-sub": MOCK_SUBS[role], "x-user-email": user.email, "x-user-groups": role };
}

const AuthContext = createContext(null);

/** Chỉ chế độ giả lập mới đọc phiên lưu sẵn; bản build Cognito bỏ qua phiên giả lập còn sót. */
function readStoredUser() {
  if (!isMockMode()) return null;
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
  // Bản sao đồng bộ của `user` cho handler 401: nhiều request cùng trả 401 thì chỉ request đầu
  // còn thấy phiên, các request sau không báo hết phiên lần nữa.
  const userRef = useRef(user);

  const logout = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    userRef.current = null;
    setUser(null);
  }, []);

  const loginAs = useCallback(
    (role) => {
      if (!isMock) return;
      const mockUser = {
        sub: MOCK_SUBS[role] ?? `mock-${role}`,
        email: `${role}@example.com`,
        name: `${ROLE_LABELS[role] ?? role} (thử)`,
        "cognito:groups": [role],
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(mockUser));
      userRef.current = mockUser;
      setUser(mockUser);
    },
    [isMock],
  );

  // Phiên hết hạn (API trả 401): AppLayout thấy cờ này thì chuyển về /login, kể cả từ trang công khai.
  const [sessionExpired, setSessionExpired] = useState(false);
  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  // useLayoutEffect chạy trước mọi useEffect của trang con, nên lời gọi API đầu tiên của trang
  // (khi F5) đã có token provider và handler 401.
  useLayoutEffect(() => {
    // TODO (Đợt 2): trả ID token của Cognito. Chế độ giả lập không có token thật.
    setTokenProvider(() => null);
    setIdentityHeadersProvider(isMock ? () => mockIdentityHeaders(userRef.current) : null);
    setUnauthorizedHandler(() => {
      // Khách gọi nhầm API cần đăng nhập: không có phiên nào để báo hết hạn, trang tự xử lý lỗi.
      if (!userRef.current) return;
      logout();
      setSessionExpired(true);
    });
    return () => {
      setTokenProvider(null);
      setIdentityHeadersProvider(null);
      setUnauthorizedHandler(null);
    };
  }, [isMock, logout]);

  const value = useMemo(() => {
    const role = user?.["cognito:groups"]?.[0] ?? null;
    return {
      user,
      role,
      isAuthenticated: Boolean(user),
      isMock,
      loginAs,
      logout,
      sessionExpired,
      clearSessionExpired,
    };
  }, [user, isMock, loginAs, logout, sessionExpired, clearSessionExpired]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth phải dùng bên trong <AuthProvider>");
  return value;
}
