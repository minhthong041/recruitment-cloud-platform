import { ApiError, apiPost } from "./client.js";

const MB = 1024 * 1024;

/** Giới hạn giống POST /api/applications/uploads (docs/openapi/application-service.yaml). */
export const UPLOAD_RULES = {
  cv: { accept: ["application/pdf"], maxBytes: 5 * MB, label: "PDF, tối đa 5 MB" },
  avatar: { accept: ["image/jpeg", "image/png", "image/webp"], maxBytes: 2 * MB, label: "JPG, PNG, WEBP, tối đa 2 MB" },
  logo: { accept: ["image/jpeg", "image/png", "image/webp"], maxBytes: 2 * MB, label: "JPG, PNG, WEBP, tối đa 2 MB" },
};

/** Kiểm tra trước khi xin vé upload; trả câu lỗi hoặc null. Server và S3 vẫn kiểm lại. */
export function validateUpload(purpose, file) {
  const rule = UPLOAD_RULES[purpose];
  if (!file) return "Chưa chọn file.";
  if (!rule.accept.includes(file.type)) return `Định dạng không hợp lệ (${rule.label}).`;
  if (file.size === 0) return "File rỗng.";
  if (file.size > rule.maxBytes) return `File quá lớn (${rule.label}).`;
  return null;
}

/**
 * Upload file thẳng lên S3: xin Pre-signed POST từ Application Service rồi gửi multipart/form-data
 * (các `fields` trước, `file` cuối cùng). Trả { key, publicUrl }.
 * Request tới S3 không kèm JWT hay header danh tính: chữ ký nằm trong `fields`.
 */
export async function uploadFile(purpose, file, { signal } = {}) {
  const message = validateUpload(purpose, file);
  if (message) throw new ApiError(400, message, { fieldErrors: { file: message } });

  const ticket = await apiPost("/api/applications/uploads", { purpose, content_type: file.type }, { signal });

  const form = new FormData();
  for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
  form.append("file", file);

  let response;
  try {
    response = await fetch(ticket.url, { method: "POST", body: form, signal });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "Không tải được file lên kho lưu trữ, vui lòng thử lại.");
  }
  if (!response.ok) {
    // S3 trả XML (EntityTooLarge, AccessDenied khi vé hết hạn...): báo chung, chi tiết xem ở DevTools.
    throw new ApiError(response.status, "Kho lưu trữ từ chối file, vui lòng chọn lại file và thử lại.");
  }
  return { key: ticket.key, publicUrl: ticket.public_url };
}

/** URL xem ảnh avatar/logo qua CloudFront; null nếu chưa cấu hình VITE_MEDIA_BASE_URL hoặc chưa có ảnh. */
export function mediaUrl(key, base = import.meta.env.VITE_MEDIA_BASE_URL) {
  if (!key || !base) return null;
  return `${base.replace(/\/+$/, "")}/${key}`;
}
