/**
 * Lớp mỏng bọc `aws-amplify/auth` (User Pool, đăng nhập SRP). Các trang và AuthProvider chỉ gọi qua đây,
 * nên test chỉ cần mock file này. Amplify lưu phiên ở localStorage và tự làm mới token khi sắp hết hạn.
 */
import { Amplify } from "aws-amplify";
import {
  autoSignIn,
  confirmResetPassword,
  confirmSignUp,
  fetchAuthSession,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
  updatePassword,
} from "aws-amplify/auth";

/** Cấu hình Amplify từ biến môi trường; thiếu biến thì trả false (trang báo chưa cấu hình). */
export function configureCognito(env = import.meta.env) {
  const userPoolId = env.VITE_COGNITO_USER_POOL_ID;
  const userPoolClientId = env.VITE_COGNITO_CLIENT_ID;
  if (!userPoolId || !userPoolClientId) return false;
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } });
  return true;
}

/** Đăng ký; Cognito gửi mã xác nhận tới email. `role` ghi vào `custom:role` (Lambda Post-Confirmation gán group). */
export async function register({ email, password, role }) {
  await signUp({
    username: email,
    password,
    options: { userAttributes: { email, "custom:role": role }, autoSignIn: true },
  });
}

/** Xác nhận mã; tự đăng nhập nếu được. `signedIn: false` thì người dùng đăng nhập lại bằng tay. */
export async function confirmRegistration(email, code) {
  const { nextStep } = await confirmSignUp({ username: email, confirmationCode: code });
  if (nextStep?.signUpStep !== "COMPLETE_AUTO_SIGN_IN") return { signedIn: false };
  try {
    const result = await autoSignIn();
    return { signedIn: result?.nextStep?.signInStep === "DONE" };
  } catch {
    return { signedIn: false };
  }
}

export async function resendCode(email) {
  await resendSignUpCode({ username: email });
}

/** Đăng nhập: "signedIn" hoặc "confirmSignUp" (tài khoản chưa xác nhận email). */
export async function login(email, password) {
  let result;
  try {
    result = await signIn({ username: email, password });
  } catch (error) {
    if (error?.name !== "UserAlreadyAuthenticatedException") throw error;
    // Amplify còn giữ phiên cũ (có thể của người khác trên cùng máy): đăng xuất rồi kiểm tra đúng email,
    // mật khẩu vừa nhập, không dùng lại phiên cũ.
    await signOut();
    result = await signIn({ username: email, password });
  }
  const step = result?.nextStep?.signInStep;
  if (step === "DONE") return "signedIn";
  if (step === "CONFIRM_SIGN_UP") return "confirmSignUp";
  // Ví dụ RESET_PASSWORD, CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED (tài khoản do admin tạo): web chưa hỗ trợ.
  throw Object.assign(new Error(`Bước đăng nhập chưa hỗ trợ: ${step}`), { name: "UnsupportedSignInStep" });
}

/**
 * Quên mật khẩu, bước 1: Cognito gửi mã tới email đã xác minh. User pool bật prevent_user_existence_errors,
 * nên email chưa đăng ký cũng "thành công" (không lộ email nào có tài khoản).
 */
export async function requestPasswordReset(email) {
  await resetPassword({ username: email });
}

/** Quên mật khẩu, bước 2: đặt mật khẩu mới bằng mã trong email. Người dùng đăng nhập lại bằng mật khẩu mới. */
export async function confirmPasswordReset(email, code, newPassword) {
  await confirmResetPassword({ username: email, confirmationCode: code, newPassword });
}

/**
 * Đổi mật khẩu khi đang đăng nhập (Cognito ChangePassword, dùng access token của phiên hiện tại).
 * Phiên hiện tại vẫn giữ nguyên; các thiết bị khác dùng tới khi token của chúng hết hạn.
 */
export async function changePassword(oldPassword, newPassword) {
  await updatePassword({ oldPassword, newPassword });
}

export async function logout() {
  await signOut();
}

/** Claims của ID token đang có (sub, email, cognito:groups...), hoặc null nếu chưa đăng nhập/không đọc được. */
export async function currentClaims() {
  try {
    const session = await fetchAuthSession();
    return session?.tokens?.idToken?.payload ?? null;
  } catch {
    return null;
  }
}

/**
 * ID token (chuỗi JWT) cho header Authorization.
 * - `null`: không còn phiên (refresh token hết hạn/bị thu hồi: Amplify xóa token, không ném lỗi).
 * - Ném lỗi: lỗi tạm thời (mạng, Cognito 5xx, throttling); Amplify vẫn giữ token, phiên còn dùng được.
 */
export async function getIdToken() {
  const session = await fetchAuthSession();
  return session?.tokens?.idToken?.toString() ?? null;
}

const MESSAGES = {
  UsernameExistsException: "Email này đã được đăng ký.",
  InvalidPasswordException: "Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.",
  CodeMismatchException: "Mã xác nhận không đúng.",
  ExpiredCodeException: "Mã xác nhận đã hết hạn, hãy gửi lại mã.",
  LimitExceededException: "Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại.",
  TooManyRequestsException: "Thử quá nhiều lần, vui lòng đợi vài phút rồi thử lại.",
  NotAuthorizedException: "Email hoặc mật khẩu không đúng.",
  UserNotFoundException: "Email hoặc mật khẩu không đúng.",
  NetworkError: "Không kết nối được tới máy chủ đăng nhập, vui lòng thử lại.",
  // Lambda Pre Sign-up từ chối khi custom:role không phải candidate/employer.
  UserLambdaValidationException: "Đăng ký bị từ chối, vui lòng chọn vai trò Ứng viên hoặc Nhà tuyển dụng rồi thử lại.",
  // Gặp khi gửi lại mã cho tài khoản đã xác nhận, hoặc tham số sai định dạng.
  InvalidParameterException: "Thông tin không hợp lệ, hoặc tài khoản đã được xác nhận (hãy đăng nhập).",
  PasswordResetRequiredException: "Tài khoản cần đặt lại mật khẩu, vui lòng liên hệ quản trị.",
  UnsupportedSignInStep: "Tài khoản cần xử lý thêm (ví dụ đặt lại mật khẩu) trước khi đăng nhập, vui lòng liên hệ quản trị.",
};

// Bước 1 (gửi mã): InvalidParameterException nghĩa là tài khoản chưa xác nhận email.
export const REQUEST_RESET_MESSAGES = {
  InvalidParameterException:
    "Không gửi được mã: tài khoản chưa xác nhận email. Hãy xác nhận email trước rồi đặt lại mật khẩu.",
  NotAuthorizedException: "Không đặt lại được mật khẩu cho tài khoản này, vui lòng liên hệ quản trị.",
};

// Bước 2 (đặt lại mật khẩu): cùng tên lỗi nhưng mang nghĩa khác lúc đăng nhập/xác nhận đăng ký.
export const CONFIRM_RESET_MESSAGES = {
  InvalidParameterException: "Thông tin không hợp lệ, vui lòng kiểm tra mã và mật khẩu mới.",
  UserNotFoundException: "Mã xác nhận không đúng.",
  NotAuthorizedException: "Không đặt lại được mật khẩu cho tài khoản này, vui lòng liên hệ quản trị.",
};

// Đổi mật khẩu khi đang đăng nhập: NotAuthorizedException là mật khẩu hiện tại sai.
export const CHANGE_PASSWORD_MESSAGES = {
  NotAuthorizedException: "Mật khẩu hiện tại không đúng.",
  InvalidParameterException: "Thông tin không hợp lệ, vui lòng kiểm tra lại mật khẩu.",
};

/** Lỗi Cognito/Amplify → câu tiếng Việt cho người dùng. `overrides` thay câu theo từng luồng. */
export function cognitoErrorMessage(error, overrides = {}) {
  return overrides[error?.name] ?? MESSAGES[error?.name] ?? "Có lỗi xảy ra, vui lòng thử lại.";
}
