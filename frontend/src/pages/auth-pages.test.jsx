import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.jsx";
import * as cognito from "../auth/cognito.js";
import { routes } from "../router.jsx";
import "../test/preloadPages.js";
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
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    changePassword: vi.fn(),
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
  notifications.clean();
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

  it("forgot-password link carries the typed email", async () => {
    const user = userEvent.setup();
    const router = renderAt("/login");
    await user.type(await screen.findByRole("textbox", { name: "Email" }), "hr@example.com");
    await user.click(screen.getByRole("link", { name: "Quên mật khẩu?" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/forgot-password"));
    expect(await screen.findByRole("textbox", { name: "Email" })).toHaveValue("hr@example.com");
  });
});

async function fillRegister(user, { role, email = "hr@example.com", password = "Abcdefg1", again = password } = {}) {
  if (role) await user.click(await screen.findByText(role));
  await user.type(await screen.findByRole("textbox", { name: "Email" }), email);
  await user.type(screen.getByLabelText(/^Mật khẩu/), password);
  await user.type(screen.getByLabelText(/^Nhập lại mật khẩu/), again);
  await user.click(screen.getByRole("button", { name: "Đăng ký" }));
}

async function enterCode(user, code = "123456") {
  await user.type(await screen.findByRole("textbox", { name: "Mã xác nhận" }), code);
  await user.click(screen.getByRole("button", { name: "Xác nhận" }));
}

describe("Đăng ký (Cognito)", () => {
  it("register sends the chosen role then confirms and signs in", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.register).mockResolvedValue(undefined);
    vi.mocked(cognito.confirmRegistration).mockResolvedValue({ signedIn: true });
    const router = renderAt("/register");
    await fillRegister(user, { role: "Nhà tuyển dụng" });
    expect(cognito.register).toHaveBeenCalledWith({ email: "hr@example.com", password: "Abcdefg1", role: "employer" });
    expect(await screen.findByText(/hr@example\.com/)).toBeInTheDocument();
    vi.mocked(cognito.currentClaims).mockResolvedValue(EMPLOYER);
    await enterCode(user);
    expect(cognito.confirmRegistration).toHaveBeenCalledWith("hr@example.com", "123456");
    await waitFor(() => expect(router.state.location.pathname).toBe("/employer/jobs"));
  });

  it("defaults to the candidate role", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.register).mockResolvedValue(undefined);
    renderAt("/register");
    await fillRegister(user, { email: "c@example.com" });
    expect(cognito.register).toHaveBeenCalledWith(expect.objectContaining({ role: "candidate" }));
  });

  it("weak password is rejected before calling Cognito", async () => {
    const user = userEvent.setup();
    renderAt("/register");
    await fillRegister(user, { password: "abcdefgh" });
    expect(await screen.findByText("Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.")).toBeInTheDocument();
    expect(cognito.register).not.toHaveBeenCalled();
  });

  it("password mismatch", async () => {
    const user = userEvent.setup();
    renderAt("/register");
    await fillRegister(user, { again: "Abcdefg2" });
    expect(await screen.findByText("Mật khẩu nhập lại không khớp.")).toBeInTheDocument();
    expect(cognito.register).not.toHaveBeenCalled();
  });

  it("existing email shows the message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.register).mockRejectedValue(named("UsernameExistsException"));
    renderAt("/register");
    await fillRegister(user);
    expect(await screen.findByText("Email này đã được đăng ký.")).toBeInTheDocument();
  });

  it("opens the code step from login state and resends the code", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.resendCode).mockResolvedValue(undefined);
    renderAt("/register", { confirmEmail: "new@example.com" });
    expect(await screen.findByRole("textbox", { name: "Mã xác nhận" })).toBeInTheDocument();
    expect(screen.getByText(/new@example\.com/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Gửi lại mã" }));
    expect(cognito.resendCode).toHaveBeenCalledWith("new@example.com");
    expect(await screen.findByText("Đã gửi lại mã.")).toBeInTheDocument();
  });

  it("code step from login explains the code may have expired", async () => {
    renderAt("/register", { confirmEmail: "new@example.com" });
    expect(await screen.findByText(/chưa xác nhận email/)).toBeInTheDocument();
    expect(screen.getByText(/bấm Gửi lại mã nếu mã đã hết hạn/)).toBeInTheDocument();
    expect(cognito.resendCode).not.toHaveBeenCalled();
  });

  it("code step can go back to use another email", async () => {
    const user = userEvent.setup();
    renderAt("/register", { confirmEmail: "new@example.com" });
    await user.click(await screen.findByRole("button", { name: "Dùng email khác" }));
    expect(await screen.findByRole("button", { name: "Đăng ký" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Mã xác nhận" })).toBeNull();
  });

  it("login link keeps the return path", async () => {
    const user = userEvent.setup();
    const from = { pathname: "/jobs/abc", search: "", hash: "" };
    const router = renderAt("/register", { from });
    await user.click(await screen.findByRole("link", { name: "Đã có tài khoản? Đăng nhập" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.state).toMatchObject({ from });
  });

  it("wrong code shows the message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.confirmRegistration).mockRejectedValue(named("CodeMismatchException"));
    renderAt("/register", { confirmEmail: "new@example.com" });
    await enterCode(user, "000000");
    expect(await screen.findByText("Mã xác nhận không đúng.")).toBeInTheDocument();
  });

  it("auto sign-in failure goes to login", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.confirmRegistration).mockResolvedValue({ signedIn: false });
    const router = renderAt("/register", { confirmEmail: "new@example.com" });
    await enterCode(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("mock mode shows the hint", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "mock");
    renderAt("/register");
    expect(await screen.findByText(/Chế độ thử không cần đăng ký/)).toBeInTheDocument();
  });
});

async function requestCode(user, email = "hr@example.com") {
  await user.type(await screen.findByRole("textbox", { name: "Email" }), email);
  await user.click(screen.getByRole("button", { name: "Gửi mã" }));
}

async function fillReset(user, { code = "123456", password = "Newpass1", again = password } = {}) {
  await user.type(await screen.findByRole("textbox", { name: "Mã xác nhận" }), code);
  await user.type(screen.getByLabelText(/^Mật khẩu mới/), password);
  await user.type(screen.getByLabelText(/^Nhập lại mật khẩu mới/), again);
  await user.click(screen.getByRole("button", { name: "Đặt lại mật khẩu" }));
}

describe("Quên mật khẩu (Cognito)", () => {
  it("sends the code then resets the password and goes to login", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    vi.mocked(cognito.confirmPasswordReset).mockResolvedValue(undefined);
    const router = renderAt("/forgot-password");
    await requestCode(user);
    expect(cognito.requestPasswordReset).toHaveBeenCalledWith("hr@example.com");
    expect(await screen.findByText(/mã đặt lại mật khẩu đã được gửi/)).toBeInTheDocument();
    await fillReset(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(cognito.confirmPasswordReset).toHaveBeenCalledWith("hr@example.com", "123456", "Newpass1");
    expect(await screen.findByText(/Đã đặt lại mật khẩu/)).toBeInTheDocument();
  });

  it("weak or mismatched password is rejected before calling Cognito", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    renderAt("/forgot-password");
    await requestCode(user);
    await fillReset(user, { password: "short" });
    expect(await screen.findByText(/Mật khẩu chưa đủ mạnh/)).toBeInTheDocument();
    expect(cognito.confirmPasswordReset).not.toHaveBeenCalled();
  });

  it("wrong code shows the message and stays on the page", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    vi.mocked(cognito.confirmPasswordReset).mockRejectedValue(named("CodeMismatchException"));
    const router = renderAt("/forgot-password");
    await requestCode(user);
    await fillReset(user);
    expect(await screen.findByText("Mã xác nhận không đúng.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/forgot-password");
  });

  it("unconfirmed account explains why no code is sent and links to confirm email", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockRejectedValue(named("InvalidParameterException"));
    const router = renderAt("/forgot-password");
    await requestCode(user);
    expect(await screen.findByText(/tài khoản chưa xác nhận email/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Mã xác nhận" })).toBeNull();
    await user.click(screen.getByRole("link", { name: "Đi tới xác nhận email" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/register"));
    expect(await screen.findByText(/chưa xác nhận email/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi lại mã" })).toBeInTheDocument();
  });

  it("step 2 InvalidParameterException does not show the unconfirmed-email message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    vi.mocked(cognito.confirmPasswordReset).mockRejectedValue(named("InvalidParameterException"));
    renderAt("/forgot-password");
    await requestCode(user);
    await fillReset(user);
    expect(await screen.findByText("Thông tin không hợp lệ, vui lòng kiểm tra mã và mật khẩu mới.")).toBeInTheDocument();
  });

  it("pasting a code with spaces strips whitespace without truncating the last digit", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    vi.mocked(cognito.confirmPasswordReset).mockResolvedValue(undefined);
    const router = renderAt("/forgot-password");
    await requestCode(user);
    const codeInput = await screen.findByRole("textbox", { name: "Mã xác nhận" });
    await user.click(codeInput);
    await user.paste(" 123456");
    expect(codeInput).toHaveValue("123456");
    await user.type(screen.getByLabelText(/^Mật khẩu mới/), "Newpass1");
    await user.type(screen.getByLabelText(/^Nhập lại mật khẩu mới/), "Newpass1");
    await user.click(screen.getByRole("button", { name: "Đặt lại mật khẩu" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(cognito.confirmPasswordReset).toHaveBeenCalledWith("hr@example.com", "123456", "Newpass1");
  });

  it("resends the code and keeps the typed email when switching back", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.requestPasswordReset).mockResolvedValue(undefined);
    renderAt("/forgot-password");
    await requestCode(user);
    await user.click(await screen.findByRole("button", { name: "Gửi lại mã" }));
    await waitFor(() => expect(cognito.requestPasswordReset).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Dùng email khác" }));
    expect(await screen.findByRole("textbox", { name: "Email" })).toHaveValue("hr@example.com");
  });

  it("mock mode explains there is no reset", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "mock");
    renderAt("/forgot-password");
    expect(await screen.findByText(/không có chức năng đặt lại mật khẩu/)).toBeInTheDocument();
  });
});

async function fillChangePassword(user, { current = "Oldpass1", password = "Newpass1", again = password } = {}) {
  await user.type(await screen.findByLabelText(/^Mật khẩu hiện tại/), current);
  await user.type(screen.getByLabelText(/^Mật khẩu mới/), password);
  await user.type(screen.getByLabelText(/^Nhập lại mật khẩu mới/), again);
  await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));
}

describe("Đổi mật khẩu (Cognito)", () => {
  beforeEach(() => vi.mocked(cognito.currentClaims).mockResolvedValue(EMPLOYER));

  it("guests are sent to login", async () => {
    vi.mocked(cognito.currentClaims).mockResolvedValue(null);
    const router = renderAt("/account/password");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("changes the password, clears the form and stays signed in", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.changePassword).mockResolvedValue(undefined);
    const router = renderAt("/account/password");
    await fillChangePassword(user);
    expect(await screen.findByText(/Đã đổi mật khẩu/)).toBeInTheDocument();
    expect(cognito.changePassword).toHaveBeenCalledWith("Oldpass1", "Newpass1");
    expect(screen.getByLabelText(/^Mật khẩu hiện tại/)).toHaveValue("");
    expect(router.state.location.pathname).toBe("/account/password");
    expect(cognito.logout).not.toHaveBeenCalled();
  });

  it("weak, unchanged or mismatched passwords are rejected before calling Cognito", async () => {
    const user = userEvent.setup();
    renderAt("/account/password");
    await fillChangePassword(user, { password: "short" });
    expect(await screen.findByText(/Mật khẩu chưa đủ mạnh/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/^Mật khẩu mới/));
    await user.type(screen.getByLabelText(/^Mật khẩu mới/), "Oldpass1");
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));
    expect(await screen.findByText("Mật khẩu mới phải khác mật khẩu hiện tại.")).toBeInTheDocument();
    expect(screen.getByText("Mật khẩu nhập lại không khớp.")).toBeInTheDocument();
    expect(cognito.changePassword).not.toHaveBeenCalled();
  });

  it("wrong current password shows its own message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.changePassword).mockRejectedValue(named("NotAuthorizedException"));
    renderAt("/account/password");
    await fillChangePassword(user);
    expect(await screen.findByText("Mật khẩu hiện tại không đúng.")).toBeInTheDocument();
  });

  it("too many attempts shows the wait message", async () => {
    const user = userEvent.setup();
    vi.mocked(cognito.changePassword).mockRejectedValue(named("LimitExceededException"));
    renderAt("/account/password");
    await fillChangePassword(user);
    expect(await screen.findByText("Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại.")).toBeInTheDocument();
  });

  it("forgot current password signs out and opens forgot-password with the email", async () => {
    const user = userEvent.setup();
    const router = renderAt("/account/password");
    await user.click(await screen.findByRole("link", { name: "Đăng xuất và đặt lại qua email" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/forgot-password"));
    expect(cognito.logout).toHaveBeenCalled();
    expect(await screen.findByRole("textbox", { name: "Email" })).toHaveValue("hr@example.com");
    // Cờ signOut đã bị bỏ khỏi lịch sử: bấm Back về đây sau khi đăng nhập lại không đăng xuất nữa.
    expect(router.state.location.state?.signOut).toBeUndefined();
  });
});
