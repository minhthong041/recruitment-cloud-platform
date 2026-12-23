import { MantineProvider } from "@mantine/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../api/client.js";
import { AuthProvider, MOCK_SUBS, mockIdentityHeaders, useAuth } from "./AuthProvider.jsx";
import { isMockMode } from "./mode.js";
import { RequireRole } from "./RequireRole.jsx";
import * as cognito from "./cognito.js";
import { callsTo, mockApi } from "../test/fetchMock.js";

it("mock headers require exactly one recognized role, regardless of group order", () => {
  expect(mockIdentityHeaders({ "cognito:groups": ["admin", "candidate"] })).toBeNull();
  expect(mockIdentityHeaders({ "cognito:groups": ["other", "admin"] })["x-user-groups"]).toBe("admin");
});

// Amplify không chạy trong test: giả lập lớp bọc, giữ nguyên cognitoErrorMessage thật.
vi.mock("./cognito.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    configureCognito: vi.fn(() => true),
    currentClaims: vi.fn(async () => null),
    getIdToken: vi.fn(async () => null),
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    register: vi.fn(),
    confirmRegistration: vi.fn(),
    resendCode: vi.fn(),
  };
});

let auth;
function Probe() {
  auth = useAuth();
  return <p>role:{auth.role ?? "none"}</p>;
}

function renderApp(path = "/") {
  return render(
    <MantineProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Probe />
          <Routes>
            <Route path="/" element={<p>Trang chủ</p>} />
            <Route path="/login" element={<p>Trang đăng nhập</p>} />
            <Route element={<RequireRole role="candidate" />}>
              <Route path="/candidate/profile" element={<p>Hồ sơ ứng viên</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </MantineProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isMockMode", () => {
  it("follows env", () => {
    expect(isMockMode({ DEV: true })).toBe(true);
    expect(isMockMode({ DEV: false })).toBe(false);
    expect(isMockMode({ DEV: false, VITE_AUTH_MODE: "mock" })).toBe(true);
    expect(isMockMode({ DEV: true, VITE_AUTH_MODE: "cognito" })).toBe(false);
  });
});

describe("AuthProvider", () => {
  it("loginAs persists and restores", () => {
    const first = renderApp();
    act(() => auth.loginAs("candidate"));
    expect(auth.role).toBe("candidate");
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.user["cognito:groups"]).toEqual(["candidate"]);
    expect(sessionStorage.getItem("rcp.mockUser")).not.toBeNull();

    first.unmount();
    renderApp();
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.role).toBe("candidate");
  });

  it("ignores stored mock session outside mock mode", () => {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: "x", email: "x@example.com", "cognito:groups": ["candidate"] }),
    );
    vi.stubEnv("VITE_AUTH_MODE", "cognito");
    try {
      renderApp();
      expect(auth.isAuthenticated).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("logout clears session", () => {
    renderApp();
    act(() => auth.loginAs("employer"));
    act(() => auth.logout());
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.role).toBeNull();
    expect(sessionStorage.getItem("rcp.mockUser")).toBeNull();
  });

  it("mock session sends identity headers like API Gateway", async () => {
    renderApp();
    const fetch = vi.fn().mockImplementation(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await apiGet("/api/x");
    expect(new Headers(fetch.mock.calls[0][1].headers).has("x-user-sub")).toBe(false);

    act(() => auth.loginAs("candidate"));
    await apiGet("/api/x");
    const headers = new Headers(fetch.mock.calls[1][1].headers);
    expect(headers.get("x-user-sub")).toBe(MOCK_SUBS.candidate);
    expect(headers.get("x-user-email")).toBe("candidate@example.com");
    expect(headers.get("x-user-groups")).toBe("candidate");
  });

  it("cognito mode never sends identity headers", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "cognito");
    try {
      renderApp();
      const fetch = vi.fn().mockImplementation(async () => new Response("{}", { status: 200 }));
      vi.stubGlobal("fetch", fetch);
      await apiGet("/api/x");
      expect(new Headers(fetch.mock.calls[0][1].headers).has("x-user-sub")).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("unauthorized handler logs out", async () => {
    renderApp();
    act(() => auth.loginAs("candidate"));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"Hết phiên."}', { status: 401 })),
    );
    await act(async () => {
      await apiGet("/api/x").catch(() => {});
    });
    expect(auth.isAuthenticated).toBe(false);
  });
});

describe("401 without a session", () => {
  it("does not flag session expired for a guest", async () => {
    renderApp();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"Chưa đăng nhập."}', { status: 401 })),
    );
    await act(async () => {
      await apiGet("/api/x").catch(() => {});
    });
    expect(auth.sessionExpired).toBe(false);
  });

  it("flags session expired once for parallel 401s", async () => {
    renderApp();
    act(() => auth.loginAs("candidate"));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(new Response('{"detail":"Hết phiên."}', { status: 401 })),
      ),
    );
    await act(async () => {
      await Promise.all([apiGet("/api/a").catch(() => {}), apiGet("/api/b").catch(() => {})]);
    });
    expect(auth.sessionExpired).toBe(true);
    act(() => auth.clearSessionExpired());
    await act(async () => {
      await apiGet("/api/c").catch(() => {});
    });
    expect(auth.sessionExpired).toBe(false);
  });
});

describe("API hooks are ready before pages fetch", () => {
  function Fetcher() {
    useEffect(() => {
      apiGet("/api/x").catch(() => {});
    }, []);
    return null;
  }

  it("401 from a child's first effect logs out", async () => {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: "x", email: "x@example.com", "cognito:groups": ["candidate"] }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"Hết phiên."}', { status: 401 })),
    );
    render(
      <MantineProvider>
        <AuthProvider>
          <MemoryRouter>
            <Probe />
            <Fetcher />
          </MemoryRouter>
        </AuthProvider>
      </MantineProvider>,
    );
    await waitFor(() => expect(auth.isAuthenticated).toBe(false));
  });
});

describe("RequireRole", () => {
  it("redirects guest to login", () => {
    renderApp("/candidate/profile");
    expect(screen.getByText("Trang đăng nhập")).toBeInTheDocument();
  });

  it("blocks wrong role", () => {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: "x", email: "x@example.com", "cognito:groups": ["employer"] }),
    );
    renderApp("/candidate/profile");
    expect(screen.getByText("Bạn không có quyền xem trang này.")).toBeInTheDocument();
  });

  it("allows matching role", () => {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: "x", email: "x@example.com", "cognito:groups": ["candidate"] }),
    );
    renderApp("/candidate/profile");
    expect(screen.getByText("Hồ sơ ứng viên")).toBeInTheDocument();
  });
});

describe("Cognito mode", () => {
  const CANDIDATE = { sub: "c-sub", email: "c@example.com", "cognito:groups": ["candidate"] };
  const named = (name) => Object.assign(new Error(name), { name });

  beforeEach(() => {
    vi.stubEnv("VITE_AUTH_MODE", "cognito");
    vi.mocked(cognito.configureCognito).mockReturnValue(true);
    vi.mocked(cognito.currentClaims).mockResolvedValue(null);
    vi.mocked(cognito.getIdToken).mockResolvedValue(null);
    vi.mocked(cognito.logout).mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("restores session on reload without redirecting", async () => {
    let resolve;
    vi.mocked(cognito.currentClaims).mockReturnValue(new Promise((r) => (resolve = r)));
    renderApp("/candidate/profile");
    expect(screen.queryByText("Trang đăng nhập")).toBeNull();
    await act(async () => resolve(CANDIDATE));
    expect(await screen.findByText("Hồ sơ ứng viên")).toBeInTheDocument();
    expect(screen.queryByText("Trang đăng nhập")).toBeNull();
  });

  it("restored session without a role is signed out", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue({ sub: "s", email: "s@example.com" });
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    expect(auth.isAuthenticated).toBe(false);
    expect(cognito.logout).toHaveBeenCalledTimes(1);
  });

  it("guest sends no Authorization", async () => {
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    const fetch = mockApi({ "GET /api/jobs": { results: [] } });
    await apiGet("/api/jobs");
    expect(callsTo(fetch, "GET", "/api/jobs")[0].headers.has("Authorization")).toBe(false);
    expect(cognito.getIdToken).not.toHaveBeenCalled();
  });

  it("signed-in requests carry the ID token and no x-user headers", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue(CANDIDATE);
    vi.mocked(cognito.getIdToken).mockResolvedValue("id.jwt");
    renderApp();
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    const fetch = mockApi({ "GET /api/x": {} });
    await apiGet("/api/x");
    const { headers } = callsTo(fetch, "GET", "/api/x")[0];
    expect(headers.get("Authorization")).toBe("Bearer id.jwt");
    expect(headers.has("x-user-sub")).toBe(false);
    expect(headers.has("x-user-groups")).toBe(false);
  });

  it("transient token error keeps the session", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue(CANDIDATE);
    vi.mocked(cognito.getIdToken).mockRejectedValue(named("NetworkError"));
    renderApp();
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    const fetch = mockApi({});
    await act(async () => {
      await expect(apiGet("/api/a")).rejects.toMatchObject({ status: 0 });
    });
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.sessionExpired).toBe(false);
    expect(cognito.logout).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("token refresh failure expires the session once", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue(CANDIDATE);
    // Refresh token hết hạn/bị thu hồi: Amplify xóa token và fetchAuthSession trả tokens undefined.
    vi.mocked(cognito.getIdToken).mockResolvedValue(null);
    renderApp();
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    const fetch = mockApi({});
    await act(async () => {
      await Promise.all([apiGet("/api/a").catch(() => {}), apiGet("/api/b").catch(() => {})]);
    });
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.sessionExpired).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(cognito.logout).toHaveBeenCalledTimes(1);
  });

  it("signIn without group logs out with an error", async () => {
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    vi.mocked(cognito.login).mockResolvedValue("signedIn");
    vi.mocked(cognito.currentClaims).mockResolvedValue({ sub: "s", email: "s@example.com" });
    await act(async () => {
      await expect(auth.signIn("s@example.com", "Abcdefg1")).rejects.toThrow(
        "Tài khoản chưa được gán vai trò, vui lòng thử lại sau hoặc liên hệ quản trị.",
      );
    });
    expect(cognito.logout).toHaveBeenCalled();
    expect(auth.isAuthenticated).toBe(false);
  });

  it("signIn sets the user and calls /api/users/me", async () => {
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    vi.mocked(cognito.login).mockResolvedValue("signedIn");
    vi.mocked(cognito.currentClaims).mockResolvedValue(CANDIDATE);
    vi.mocked(cognito.getIdToken).mockResolvedValue("id.jwt");
    const fetch = mockApi({ "GET /api/users/me": { id: "c-sub", role: "candidate" } });
    await act(async () => {
      await expect(auth.signIn("c@example.com", "Abcdefg1")).resolves.toBe("signedIn");
    });
    expect(auth.role).toBe("candidate");
    await waitFor(() => expect(callsTo(fetch, "GET", "/api/users/me")).toHaveLength(1));
  });

  it("signIn returns confirmSignUp without signing in", async () => {
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    vi.mocked(cognito.login).mockResolvedValue("confirmSignUp");
    await act(async () => {
      await expect(auth.signIn("c@example.com", "Abcdefg1")).resolves.toBe("confirmSignUp");
    });
    expect(auth.isAuthenticated).toBe(false);
  });

  it("signIn maps Cognito errors", async () => {
    renderApp();
    await waitFor(() => expect(auth.initializing).toBe(false));
    vi.mocked(cognito.login).mockRejectedValue(named("NotAuthorizedException"));
    await act(async () => {
      await expect(auth.signIn("c@example.com", "x")).rejects.toThrow("Email hoặc mật khẩu không đúng.");
    });
  });

  it("logout signs out of Cognito", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue(CANDIDATE);
    renderApp();
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    act(() => auth.logout());
    expect(cognito.logout).toHaveBeenCalled();
    expect(auth.isAuthenticated).toBe(false);
  });
});
