const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

let tokenProvider = null;
let unauthorizedHandler = null;
let identityHeadersProvider = null;

/**
 * Lỗi thống nhất khi gọi API.
 * - status: mã HTTP, 0 nếu không kết nối được.
 * - message: thông báo hiển thị cho người dùng.
 * - fieldErrors: map phẳng trường → câu lỗi đầu tiên ({ "address.province": "..." }),
 *   truyền thẳng vào form.setErrors của Mantine; null nếu không có.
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

/**
 * Chỉ dùng ở chế độ giả lập (chạy local, không có API Gateway): hàm trả header danh tính
 * `x-user-sub`, `x-user-email`, `x-user-groups` mà service đọc. Trên AWS API Gateway luôn ghi đè
 * hoặc xóa các header này, nên client có gửi cũng không giả được người dùng.
 */
export function setIdentityHeadersProvider(fn) {
  identityHeadersProvider = fn;
}

function buildUrl(path, query) {
  if (!query) return `${BASE_URL}${path}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    // Mảng lặp lại khóa (?skill=a&skill=b), đúng cách DRF/FastAPI đọc danh sách.
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== null && item !== "") params.append(key, String(item));
    }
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

/** Chuỗi lỗi đầu tiên trong lỗi DRF, kể cả lỗi lồng nhau ({ address: { province: ["..."] } }). */
function firstMessage(value) {
  if (typeof value === "string") return value;
  const items = Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : [];
  for (const item of items) {
    const message = firstMessage(item);
    if (message) return message;
  }
  return null;
}

/**
 * Làm phẳng lỗi DRF thành khóa có dấu chấm, giống errors.py của các service FastAPI:
 * { address: { province: ["x"] }, experiences: [{}, { title: ["y"] }] }
 * → { "address.province": "x", "experiences.1.title": "y" }
 */
function flattenErrors(value, prefix = "", out = {}) {
  if (typeof value === "string") {
    if (prefix && !(prefix in out)) out[prefix] = value;
  } else if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "string")) {
      if (value.length > 0) flattenErrors(value[0], prefix, out);
    } else {
      value.forEach((item, index) => flattenErrors(item, prefix ? `${prefix}.${index}` : String(index), out));
    }
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      flattenErrors(item, prefix ? `${prefix}.${key}` : key, out);
    }
  }
  return out;
}

function toApiError(response, body) {
  const fallback = `${response.status} ${response.statusText}`.trim();
  if (Array.isArray(body)) {
    // DRF: raise ValidationError("...") ở view trả về ["..."].
    return new ApiError(response.status, firstMessage(body) ?? fallback, { body });
  }
  if (!body || typeof body !== "object") {
    return new ApiError(response.status, fallback, { body });
  }
  if (typeof body.detail === "string") {
    return new ApiError(response.status, body.detail, { body });
  }
  const message = firstMessage(body.non_field_errors) ?? firstMessage(body);
  if (!message) {
    return new ApiError(response.status, fallback, { body });
  }
  return new ApiError(response.status, message, { fieldErrors: flattenErrors(body), body });
}

/**
 * Gọi API qua API Gateway (hoặc Vite proxy khi chạy local).
 * Trả JSON của response, hoặc null nếu không có nội dung (204). Lỗi: ném ApiError.
 */
export async function apiRequest(method, path, { query, body, signal } = {}) {
  const headers = { Accept: "application/json" };
  let token = null;
  try {
    token = tokenProvider ? await tokenProvider() : null;
  } catch (error) {
    // Lỗi kết nối khi làm mới token (ApiError status 0): giữ phiên, báo lỗi như mất mạng.
    if (error instanceof ApiError && error.status === 0) throw error;
    // Không còn token để làm mới: coi như phiên hết hạn.
    unauthorizedHandler?.();
    throw new ApiError(401, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.");
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  Object.assign(headers, identityHeadersProvider?.() ?? {});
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
