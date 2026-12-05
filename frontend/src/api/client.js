const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

let tokenProvider = null;
let unauthorizedHandler = null;

/**
 * Lỗi thống nhất khi gọi API.
 * - status: mã HTTP, 0 nếu không kết nối được.
 * - message: thông báo hiển thị cho người dùng.
 * - fieldErrors: lỗi theo trường ({ ten_truong: ["..."] }), dùng cho form.setErrors; null nếu không có.
 * - body: nội dung lỗi gốc (nếu đọc được).
 */
export class ApiError extends Error {
  constructor(status, message, { fieldErrors = null, body = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.body = body;
  }
}

/** Hàm trả về JWT (ID token Cognito) hoặc null. Đợt 2: AuthProvider đăng ký hàm lấy token thật. */
export function setTokenProvider(fn) {
  tokenProvider = fn;
}

/** Được gọi khi API trả 401 (phiên hết hạn): AuthProvider xóa phiên và chuyển về /login. */
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

function buildUrl(path, query) {
  if (!query) return `${BASE_URL}${path}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.append(key, String(value));
  }
  const qs = params.toString();
  return `${BASE_URL}${path}${qs ? `?${qs}` : ""}`;
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toApiError(response, body) {
  const fallback = `${response.status} ${response.statusText}`.trim();
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return new ApiError(response.status, fallback, { body });
  }
  if (typeof body.detail === "string") {
    return new ApiError(response.status, body.detail, { body });
  }
  const fieldEntries = Object.entries(body).filter(
    ([, value]) => Array.isArray(value) && value.length > 0,
  );
  if (fieldEntries.length === 0) {
    return new ApiError(response.status, fallback, { body });
  }
  const message = body.non_field_errors?.[0] ?? String(fieldEntries[0][1][0]);
  return new ApiError(response.status, message, { fieldErrors: body, body });
}

/**
 * Gọi API qua API Gateway (hoặc Vite proxy khi chạy local).
 * Trả JSON của response, hoặc null nếu không có nội dung (204). Lỗi: ném ApiError.
 */
export async function apiRequest(method, path, { query, body, signal } = {}) {
  const headers = { Accept: "application/json" };
  const token = tokenProvider ? await tokenProvider() : null;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "Không kết nối được máy chủ.");
  }

  const data = await readBody(response);
  if (!response.ok) {
    if (response.status === 401) unauthorizedHandler?.();
    throw toApiError(response, data);
  }
  return data;
}

export const apiGet = (path, opts) => apiRequest("GET", path, opts);
export const apiPost = (path, body, opts) => apiRequest("POST", path, { ...opts, body });
export const apiPut = (path, body, opts) => apiRequest("PUT", path, { ...opts, body });
export const apiPatch = (path, body, opts) => apiRequest("PATCH", path, { ...opts, body });
export const apiDelete = (path, opts) => apiRequest("DELETE", path, opts);
