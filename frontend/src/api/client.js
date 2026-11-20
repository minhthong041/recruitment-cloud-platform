const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

/**
 * Gọi API qua API Gateway (hoặc Vite proxy khi chạy local).
 * TODO (Đợt 2): đính kèm JWT của Cognito vào header Authorization.
 */
export async function apiGet(path) {
  const response = await fetch(`${BASE_URL}${path}`);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return response.json();
}
