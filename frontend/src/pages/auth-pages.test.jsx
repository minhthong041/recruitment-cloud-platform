import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.jsx";
import * as cognito from "../auth/cognito.js";
import { routes } from "../router.jsx";
import { mockApi } from "../test/fetchMock.js";
import { theme } from "../theme.js";

vi.mock("../auth/cognito.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    configureCognito: vi.fn(() => true),
    currentClaims: vi.fn(async () => null),
    getIdToken: vi.fn(async () => "id.jwt"),
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    register: vi.fn(),
    confirmRegistration: vi.fn(),
    resendCode: vi.fn(),
  };
});

const EMPLOYER = { sub: "e-sub", email: "hr@example.com", "cognito:groups": ["employer"] };
const named = (name) => Object.assign(new Error(name), { name });

function renderAt(path, state) {
  const router = createMemoryRouter(routes, { initialEntries: [state ? { pathname: path, state } : path] });
  render(
    <MantineProvider theme={theme}>
      <Notifications />
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.stubEnv("VITE_AUTH_MODE", "cognito");
  vi.mocked(cognito.configureCognito).mockReturnValue(true);
  vi.mocked(cognito.currentClaims).mockResolvedValue(null);
  mockApi({ "GET /api/users/me": { id: "e-sub", role: "employer" }, "GET /api/jobs/mine": { count: 0, next: null, previous: null, results: [] } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function fillLogin(user, email, password) {
  await user.type(await screen.findByRole("textbox", { name: "Email" }), email);
  await user.type(screen.getByLabelText(/^Mật khẩu/), password);
  await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
}

describe("Đăng nhập (Cognito)", () => {
  it("cognito login goes to the role's page", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.login).mockResolvedValue("signedIn");
    const router = renderAt("/login");
    vi.mocked(cognito.currentClaims).mockResolvedValue(EMPLOYER);
    await fillLogin(user, "hr@example.com", "Abcdefg1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/employer/jobs"));
    expect(cognito.login).toHaveBeenCalledWith("hr@example.com", "Abcdefg1");
  });

  it("wrong password shows the message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.login).mockRejectedValue(named("NotAuthorizedException"));
    renderAt("/login");
    await fillLogin(user, "hr@example.com", "sai");
    expect(await screen.findByText("Email hoặc mật khẩu không đúng.")).toBeInTheDocument();
  });

  it("unconfirmed account goes to the code step", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.login).mockResolvedValue("confirmSignUp");
    const router = renderAt("/login");
    await fillLogin(user, "new@example.com", "Abcdefg1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/register"));
    expect(router.state.location.state).toMatchObject({ confirmEmail: "new@example.com" });
  });

  it("missing config shows an alert", async () => {
    vi.mocked(cognito.configureCognito).mockReturnValue(false);
    renderAt("/login");
    expect(await screen.findByText(/Chưa cấu hình Cognito/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Email" })).toBeNull();
  });

  it("links to the register page", async () => {
    renderAt("/login");
    expect(await screen.findByRole("link", { name: /Chưa có tài khoản/ })).toHaveAttribute("href", "/register");
  });
});
