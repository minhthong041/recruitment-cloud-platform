import { MantineProvider } from "@mantine/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../api/client.js";
import { AuthProvider, MOCK_SUBS, useAuth } from "./AuthProvider.jsx";
import { isMockMode } from "./mode.js";
import { RequireRole } from "./RequireRole.jsx";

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
