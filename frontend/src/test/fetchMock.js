import { vi } from "vitest";

export function jsonResponse(status, body) {
  return new Response(body === undefined || body === null ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Giả lập fetch theo bảng route: { "GET /api/users/me": body | (call) => Response | body, ... }.
 * Khóa so khớp method + đường dẫn (bỏ query); giá trị là hàm thì nhận { url, init, query, body }.
 * Không có route thì trả 404 để test thấy ngay lời gọi lạ. Trả mock để kiểm tra các lời gọi.
 */
export function mockApi(routes) {
  const fn = vi.fn(async (url, init = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const parsed = new URL(url, "http://localhost");
    const key = `${method} ${parsed.origin === "http://localhost" ? parsed.pathname : `${parsed.origin}${parsed.pathname}`}`;
    const handler = routes[key];
    if (handler === undefined) return jsonResponse(404, { detail: `Không có route giả cho ${key}` });
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    const result = typeof handler === "function" ? await handler({ url, init, query: parsed.searchParams, body }) : handler;
    return result instanceof Response ? result : jsonResponse(method === "POST" ? 201 : 200, result);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Các lời gọi đã gửi tới `METHOD /path`: [{ url, init, body, headers }]. */
export function callsTo(fn, method, path) {
  return fn.mock.calls
    .filter(([url, init = {}]) => (init.method ?? "GET") === method && new URL(url, "http://localhost").pathname === path)
    .map(([url, init = {}]) => ({
      url,
      init,
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
    }));
}
