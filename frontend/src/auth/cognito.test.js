import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("aws-amplify", () => ({ Amplify: { configure: vi.fn() } }));
vi.mock("aws-amplify/auth", () => ({
  autoSignIn: vi.fn(),
  confirmResetPassword: vi.fn(),
  confirmSignUp: vi.fn(),
  fetchAuthSession: vi.fn(),
  resendSignUpCode: vi.fn(),
  resetPassword: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  signUp: vi.fn(),
  updatePassword: vi.fn(),
}));

const { Amplify } = await import("aws-amplify");
const amplifyAuth = await import("aws-amplify/auth");
const cognito = await import("./cognito.js");

const named = (name) => Object.assign(new Error(name), { name });

beforeEach(() => vi.clearAllMocks());

describe("configureCognito", () => {
  it("returns false without both variables", () => {
    expect(cognito.configureCognito({})).toBe(false);
    expect(cognito.configureCognito({ VITE_COGNITO_USER_POOL_ID: "pool" })).toBe(false);
    expect(Amplify.configure).not.toHaveBeenCalled();
  });

  it("configures the user pool client", () => {
    const env = { VITE_COGNITO_USER_POOL_ID: "ap-southeast-1_abc", VITE_COGNITO_CLIENT_ID: "client123" };
    expect(cognito.configureCognito(env)).toBe(true);
    expect(Amplify.configure).toHaveBeenCalledWith({
      Auth: { Cognito: { userPoolId: "ap-southeast-1_abc", userPoolClientId: "client123" } },
    });
  });
});

describe("register", () => {
  it("sends the role as custom:role with auto sign-in", async () => {
    amplifyAuth.signUp.mockResolvedValue({ nextStep: { signUpStep: "CONFIRM_SIGN_UP" } });
    await cognito.register({ email: "a@example.com", password: "Abcdefg1", role: "employer" });
    expect(amplifyAuth.signUp).toHaveBeenCalledWith({
      username: "a@example.com",
      password: "Abcdefg1",
      options: { userAttributes: { email: "a@example.com", "custom:role": "employer" }, autoSignIn: true },
    });
  });
});

describe("confirmRegistration", () => {
  it("signs in automatically when Cognito allows it", async () => {
    amplifyAuth.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: "COMPLETE_AUTO_SIGN_IN" } });
    amplifyAuth.autoSignIn.mockResolvedValue({ nextStep: { signInStep: "DONE" } });
    await expect(cognito.confirmRegistration("a@example.com", "123456")).resolves.toEqual({ signedIn: true });
    expect(amplifyAuth.confirmSignUp).toHaveBeenCalledWith({ username: "a@example.com", confirmationCode: "123456" });
  });

  it("reports not signed in when auto sign-in fails", async () => {
    amplifyAuth.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: "COMPLETE_AUTO_SIGN_IN" } });
    amplifyAuth.autoSignIn.mockRejectedValue(new Error("boom"));
    await expect(cognito.confirmRegistration("a@example.com", "123456")).resolves.toEqual({ signedIn: false });
  });

  it("reports not signed in when auto sign-in stops at another step", async () => {
    amplifyAuth.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: "COMPLETE_AUTO_SIGN_IN" } });
    amplifyAuth.autoSignIn.mockResolvedValue({ nextStep: { signInStep: "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED" } });
    await expect(cognito.confirmRegistration("a@example.com", "123456")).resolves.toEqual({ signedIn: false });
  });

  it("reports not signed in when the flow is DONE without auto sign-in", async () => {
    amplifyAuth.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: "DONE" } });
    await expect(cognito.confirmRegistration("a@example.com", "123456")).resolves.toEqual({ signedIn: false });
    expect(amplifyAuth.autoSignIn).not.toHaveBeenCalled();
  });
});

describe("resendCode", () => {
  it("resends the sign-up code", async () => {
    await cognito.resendCode("a@example.com");
    expect(amplifyAuth.resendSignUpCode).toHaveBeenCalledWith({ username: "a@example.com" });
  });
});

describe("login", () => {
  it("returns signedIn when done", async () => {
    amplifyAuth.signIn.mockResolvedValue({ isSignedIn: true, nextStep: { signInStep: "DONE" } });
    await expect(cognito.login("a@example.com", "Abcdefg1")).resolves.toBe("signedIn");
    expect(amplifyAuth.signIn).toHaveBeenCalledWith({ username: "a@example.com", password: "Abcdefg1" });
  });

  it("returns confirmSignUp for an unconfirmed account", async () => {
    amplifyAuth.signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_UP" } });
    await expect(cognito.login("a@example.com", "Abcdefg1")).resolves.toBe("confirmSignUp");
  });

  it("signs out a leftover Amplify session and checks the typed credentials", async () => {
    amplifyAuth.signIn
      .mockRejectedValueOnce(named("UserAlreadyAuthenticatedException"))
      .mockResolvedValueOnce({ isSignedIn: true, nextStep: { signInStep: "DONE" } });
    await expect(cognito.login("a@example.com", "Abcdefg1")).resolves.toBe("signedIn");
    expect(amplifyAuth.signOut).toHaveBeenCalledTimes(1);
    expect(amplifyAuth.signIn).toHaveBeenCalledTimes(2);
  });

  it("a wrong password after a leftover session is still rejected", async () => {
    amplifyAuth.signIn
      .mockRejectedValueOnce(named("UserAlreadyAuthenticatedException"))
      .mockRejectedValueOnce(named("NotAuthorizedException"));
    await expect(cognito.login("b@example.com", "sai")).rejects.toMatchObject({ name: "NotAuthorizedException" });
  });

  it("rejects unsupported steps with a specific error", async () => {
    amplifyAuth.signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: "RESET_PASSWORD" } });
    const error = await cognito.login("a@example.com", "Abcdefg1").catch((e) => e);
    expect(error.name).toBe("UnsupportedSignInStep");
    expect(cognito.cognitoErrorMessage(error)).toBe(
      "Tài khoản cần xử lý thêm (ví dụ đặt lại mật khẩu) trước khi đăng nhập, vui lòng liên hệ quản trị.",
    );
  });
});

describe("session", () => {
  it("currentClaims returns the ID token payload", async () => {
    const payload = { sub: "s", email: "a@example.com", "cognito:groups": ["candidate"] };
    amplifyAuth.fetchAuthSession.mockResolvedValue({ tokens: { idToken: { payload, toString: () => "jwt" } } });
    await expect(cognito.currentClaims()).resolves.toEqual(payload);
  });

  it("currentClaims returns null on error or without tokens", async () => {
    amplifyAuth.fetchAuthSession.mockRejectedValueOnce(new Error("x"));
    await expect(cognito.currentClaims()).resolves.toBeNull();
    amplifyAuth.fetchAuthSession.mockResolvedValueOnce({});
    await expect(cognito.currentClaims()).resolves.toBeNull();
  });

  it("getIdToken returns the token string or null", async () => {
    amplifyAuth.fetchAuthSession.mockResolvedValueOnce({ tokens: { idToken: { payload: {}, toString: () => "id.jwt" } } });
    await expect(cognito.getIdToken()).resolves.toBe("id.jwt");
    amplifyAuth.fetchAuthSession.mockResolvedValueOnce({});
    await expect(cognito.getIdToken()).resolves.toBeNull();
  });

  it("getIdToken rethrows refresh errors", async () => {
    amplifyAuth.fetchAuthSession.mockRejectedValue(new Error("refresh failed"));
    await expect(cognito.getIdToken()).rejects.toThrow("refresh failed");
  });

  it("logout signs out", async () => {
    await cognito.logout();
    expect(amplifyAuth.signOut).toHaveBeenCalled();
  });
});

describe("password reset", () => {
  it("requests a reset code for the email", async () => {
    amplifyAuth.resetPassword.mockResolvedValue({ nextStep: { resetPasswordStep: "CONFIRM_RESET_PASSWORD_WITH_CODE" } });
    await cognito.requestPasswordReset("a@example.com");
    expect(amplifyAuth.resetPassword).toHaveBeenCalledWith({ username: "a@example.com" });
  });

  it("confirms the new password with the code", async () => {
    amplifyAuth.confirmResetPassword.mockResolvedValue(undefined);
    await cognito.confirmPasswordReset("a@example.com", "123456", "Abcdefg1");
    expect(amplifyAuth.confirmResetPassword).toHaveBeenCalledWith({
      username: "a@example.com",
      confirmationCode: "123456",
      newPassword: "Abcdefg1",
    });
  });

  it("propagates Cognito errors", async () => {
    amplifyAuth.confirmResetPassword.mockRejectedValue(named("CodeMismatchException"));
    await expect(cognito.confirmPasswordReset("a@example.com", "000000", "Abcdefg1")).rejects.toMatchObject({
      name: "CodeMismatchException",
    });
  });
});

describe("changePassword", () => {
  it("updates the password of the signed-in user", async () => {
    amplifyAuth.updatePassword.mockResolvedValue(undefined);
    await cognito.changePassword("Oldpass1", "Newpass1");
    expect(amplifyAuth.updatePassword).toHaveBeenCalledWith({ oldPassword: "Oldpass1", newPassword: "Newpass1" });
  });

  it("maps a wrong current password to its own message", () => {
    expect(cognito.cognitoErrorMessage(named("NotAuthorizedException"), cognito.CHANGE_PASSWORD_MESSAGES)).toBe(
      "Mật khẩu hiện tại không đúng.",
    );
  });
});

describe("cognitoErrorMessage", () => {
  it.each([
    ["UsernameExistsException", "Email này đã được đăng ký."],
    ["InvalidPasswordException", "Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số."],
    ["CodeMismatchException", "Mã xác nhận không đúng."],
    ["ExpiredCodeException", "Mã xác nhận đã hết hạn, hãy gửi lại mã."],
    ["LimitExceededException", "Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại."],
    ["TooManyRequestsException", "Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại."],
    ["NotAuthorizedException", "Email hoặc mật khẩu không đúng."],
    ["UserNotFoundException", "Email hoặc mật khẩu không đúng."],
    ["NetworkError", "Không kết nối được tới máy chủ đăng nhập, vui lòng thử lại."],
    ["UserLambdaValidationException", "Đăng ký bị từ chối, vui lòng chọn vai trò Ứng viên hoặc Nhà tuyển dụng rồi thử lại."],
    ["InvalidParameterException", "Thông tin không hợp lệ, hoặc tài khoản đã được xác nhận (hãy đăng nhập)."],
    ["PasswordResetRequiredException", "Tài khoản cần đặt lại mật khẩu, vui lòng liên hệ quản trị."],
    ["SomethingElse", "Có lỗi xảy ra, vui lòng thử lại."],
  ])("%s", (name, message) => {
    expect(cognito.cognitoErrorMessage(named(name))).toBe(message);
  });

  it("uses step-specific reset-password wording when given overrides", () => {
    const req = (name) => cognito.cognitoErrorMessage(named(name), cognito.REQUEST_RESET_MESSAGES);
    const confirm = (name) => cognito.cognitoErrorMessage(named(name), cognito.CONFIRM_RESET_MESSAGES);
    expect(req("InvalidParameterException")).toMatch(/chưa xác nhận email/);
    expect(confirm("InvalidParameterException")).toBe("Thông tin không hợp lệ, vui lòng kiểm tra mã và mật khẩu mới.");
    expect(confirm("UserNotFoundException")).toBe("Mã xác nhận không đúng.");
    expect(confirm("CodeMismatchException")).toBe("Mã xác nhận không đúng.");
    expect(confirm("NotAuthorizedException")).not.toBe("Email hoặc mật khẩu không đúng.");
  });

  it("handles a missing error", () => {
    expect(cognito.cognitoErrorMessage(undefined)).toBe("Có lỗi xảy ra, vui lòng thử lại.");
  });
});
