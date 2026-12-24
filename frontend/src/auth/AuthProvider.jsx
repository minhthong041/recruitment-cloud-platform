import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiGet, setIdentityHeadersProvider, setTokenProvider, setUnauthorizedHandler } from "../api/client.js";
import * as cognito from "./cognito.js";
import { isMockMode, ROLE_LABELS, ROLES } from "./mode.js";

const STORAGE_KEY = "rcp.mockUser";
const NO_ROLE = "Tài khoản chưa được gán vai trò, vui lòng thử lại sau hoặc liên hệ quản trị.";

// sub cố định cho mỗi vai trò thử: service cần UUID, và dữ liệu tạo khi thử local còn giữ qua các lần đăng nhập.
export const MOCK_SUBS = {
  candidate: "00000000-0000-4000-8000-000000000001",
  employer: "00000000-0000-4000-8000-000000000002",
  admin: "00000000-0000-4000-8000-000000000003",
};

// Giống Identity.role của user-service, chỉ nhận đúng một vai trò nghiệp vụ.
function resolveRole(user) {
  const groups = user?.["cognito:groups"];
  if (!Array.isArray(groups)) return null;
  const roles = Object.values(ROLES).filter((role) => groups.includes(role));
  return roles.length === 1 ? roles[0] : null;
}

/** Header danh tính thay cho API Gateway khi chạy local ở chế độ giả lập (xem setIdentityHeadersProvider). */
export function mockIdentityHeaders(user) {
  const role = resolveRole(user);
  if (!role) return null;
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

/** Gọi hàm Cognito, đổi lỗi sang câu tiếng Việt để trang hiện thẳng `error.message` (giữ `code` gốc để xử lý riêng). */
async function translated(fn, overrides) {
  try {
    return await fn();
  } catch (error) {
    throw Object.assign(new Error(cognito.cognitoErrorMessage(error, overrides)), { code: error?.name });
  }
}

/**
 * Cung cấp thông tin đăng nhập cho toàn app.
 * `user` là claims của ID token Cognito (sub, email, cognito:groups); chế độ giả lập tạo claims giả cùng dạng.
 */
export function AuthProvider({ children }) {
  const isMock = isMockMode();
  const [cognitoReady] = useState(() => !isMock && cognito.configureCognito());
  const [user, setUser] = useState(readStoredUser);
  // Chế độ Cognito: đang đọc phiên Amplify lúc mở app (F5); RequireRole chờ thay vì đẩy về /login.
  const [initializing, setInitializing] = useState(cognitoReady);
  // Bản sao đồng bộ của `user` cho handler 401 và tokenProvider: nhiều request cùng lỗi thì chỉ request
  // đầu còn thấy phiên, các request sau không báo hết phiên lần nữa.
  const userRef = useRef(user);

  const applyUser = useCallback((next) => {
    userRef.current = next;
    setUser(next);
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    if (!isMock) cognito.logout().catch(() => {});
    applyUser(null);
  }, [isMock, applyUser]);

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
      applyUser(mockUser);
    },
    [isMock, applyUser],
  );

  useEffect(() => {
    if (!cognitoReady) return undefined;
    let active = true;
    cognito
      .currentClaims()
      .then((claims) => {
        if (!active || !claims) return;
        if (claims["cognito:groups"]?.length) applyUser(claims);
        // Phiên Amplify không có vai trò: đăng xuất hẳn, không giữ token mồ côi trong localStorage.
        else cognito.logout().catch(() => {});
      })
      .finally(() => {
        if (active) setInitializing(false);
      });
    return () => {
      active = false;
    };
  }, [cognitoReady, applyUser]);

  /** Sau khi Cognito đăng nhập xong: đọc claims, bắt buộc có vai trò, tạo bản ghi users ở User Service. */
  const establishSession = useCallback(async () => {
    const claims = await cognito.currentClaims();
    if (!claims?.["cognito:groups"]?.length) {
      await cognito.logout().catch(() => {});
      applyUser(null);
      throw new Error(NO_ROLE);
    }
    applyUser(claims);
    // Các API khác của User Service trả 404 khi chưa có bản ghi users; lỗi ở đây không chặn đăng nhập.
    apiGet("/api/users/me").catch(() => {});
  }, [applyUser]);

  const signIn = useCallback(
    async (email, password) => {
      const status = await translated(() => cognito.login(email, password));
      if (status === "signedIn") await establishSession();
      return status;
    },
    [establishSession],
  );

  const signUp = useCallback((data) => translated(() => cognito.register(data)), []);

  const confirmSignUp = useCallback(
    async (email, code) => {
      const result = await translated(() => cognito.confirmRegistration(email, code));
      if (result.signedIn) await establishSession();
      return result;
    },
    [establishSession],
  );

  const resendCode = useCallback((email) => translated(() => cognito.resendCode(email)), []);

  const requestPasswordReset = useCallback(
    (email) => translated(() => cognito.requestPasswordReset(email), cognito.REQUEST_RESET_MESSAGES),
    [],
  );

  const confirmPasswordReset = useCallback(
    (email, code, newPassword) =>
      translated(() => cognito.confirmPasswordReset(email, code, newPassword), cognito.CONFIRM_RESET_MESSAGES),
    [],
  );

  const changePassword = useCallback(
    (oldPassword, newPassword) =>
      translated(() => cognito.changePassword(oldPassword, newPassword), cognito.CHANGE_PASSWORD_MESSAGES),
    [],
  );

  // Phiên hết hạn (API trả 401 hoặc không làm mới được token): AppLayout thấy cờ này thì chuyển về /login.
  const [sessionExpired, setSessionExpired] = useState(false);
  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  // useLayoutEffect chạy trước mọi useEffect của trang con, nên lời gọi API đầu tiên của trang
  // (khi F5) đã có token provider và handler 401.
  useLayoutEffect(() => {
    if (isMock) {
      setTokenProvider(() => null);
      setIdentityHeadersProvider(() => mockIdentityHeaders(userRef.current));
    } else {
      // Khách không gửi token. Có phiên mà không còn token (refresh token hết hạn) → client coi là hết phiên.
      // Lỗi tạm thời khi làm mới (mạng chập chờn) → lỗi kết nối, giữ phiên để thử lại sau.
      setTokenProvider(async () => {
        if (!userRef.current) return null;
        let token;
        try {
          token = await cognito.getIdToken();
        } catch {
          throw new ApiError(0, "Không kết nối được máy chủ đăng nhập, vui lòng thử lại.");
        }
        if (!token) throw new Error("Không lấy được ID token.");
        return token;
      });
      setIdentityHeadersProvider(null);
    }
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
    return {
      user,
      role: resolveRole(user),
      isAuthenticated: Boolean(user),
      isMock,
      cognitoReady,
      initializing,
      loginAs,
      logout,
      signIn,
      signUp,
      confirmSignUp,
      resendCode,
      requestPasswordReset,
      confirmPasswordReset,
      changePassword,
      sessionExpired,
      clearSessionExpired,
    };
  }, [
    user,
    isMock,
    cognitoReady,
    initializing,
    loginAs,
    logout,
    signIn,
    signUp,
    confirmSignUp,
    resendCode,
    requestPasswordReset,
    confirmPasswordReset,
    changePassword,
    sessionExpired,
    clearSessionExpired,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth phải dùng bên trong <AuthProvider>");
  return value;
}
