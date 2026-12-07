import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  apiGet,
  apiPost,
  setIdentityHeadersProvider,
  setTokenProvider,
  setUnauthorizedHandler,
} from "./client.js";

function jsonResponse(status, body, statusText = "") {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch(response) {
  const fn = vi.fn().mockImplementation(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

function lastCall(fn) {
  const [url, init] = fn.mock.calls.at(-1);
  return { url, init, headers: new Headers(init.headers) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiRequest", () => {
  it("attaches bearer token from provider", async () => {
    const fetch = mockFetch(jsonResponse(200, { ok: true }));
    setTokenProvider(async () => "abc");
    await apiGet("/api/x");
    expect(lastCall(fetch).headers.get("Authorization")).toBe("Bearer abc");
  });

  it("omits authorization without token", async () => {
    const fetch = mockFetch(jsonResponse(200, {}));
    await apiGet("/api/x");
    expect(lastCall(fetch).headers.has("Authorization")).toBe(false);
  });

  it("builds query string", async () => {
    const fetch = mockFetch(jsonResponse(200, []));
    await apiGet("/api/jobs", { query: { q: "dev", page: 2, empty: undefined } });
    expect(lastCall(fetch).url).toBe("/api/jobs?q=dev&page=2");
  });

  it("sends json body", async () => {
    const fetch = mockFetch(jsonResponse(201, { id: 1 }));
    await apiPost("/api/x", { a: 1 });
    const { init, headers } = lastCall(fetch);
    expect(init.method).toBe("POST");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init.body).toBe('{"a":1}');
  });

  it("adds identity headers from provider (mock mode)", async () => {
    const fetch = mockFetch(jsonResponse(200, {}));
    setIdentityHeadersProvider(() => ({ "x-user-sub": "u1", "x-user-groups": "candidate" }));
    await apiGet("/api/x");
    const { headers } = lastCall(fetch);
    expect(headers.get("x-user-sub")).toBe("u1");
    expect(headers.get("x-user-groups")).toBe("candidate");
  });

  it("returns null on 204", async () => {
    mockFetch(new Response(null, { status: 204 }));
    await expect(apiGet("/api/x")).resolves.toBeNull();
  });

  it("parses detail error", async () => {
    mockFetch(jsonResponse(404, { detail: "Không tìm thấy." }));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Không tìm thấy.");
    expect(error.fieldErrors).toBeNull();
  });

  it("parses field errors", async () => {
    const body = { title: ["Bắt buộc."], non_field_errors: ["Sai."] };
    mockFetch(jsonResponse(400, body));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error.status).toBe(400);
    expect(error.message).toBe("Sai.");
    expect(error.fieldErrors).toEqual({ title: "Bắt buộc.", non_field_errors: "Sai." });
  });

  it("uses first field error when no non_field_errors", async () => {
    mockFetch(jsonResponse(400, { title: ["Bắt buộc."] }));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error.message).toBe("Bắt buộc.");
  });

  it("falls back on non-json error", async () => {
    mockFetch(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("502 Bad Gateway");
    expect(error.fieldErrors).toBeNull();
  });

  it("network error", async () => {
    mockFetch(new TypeError("Failed to fetch"));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.message).toBe("Không kết nối được máy chủ.");
  });

  it("repeats key for array query values", async () => {
    const fetch = mockFetch(jsonResponse(200, []));
    await apiGet("/api/jobs", { query: { skill: ["python", "sql"], empty: [] } });
    expect(lastCall(fetch).url).toBe("/api/jobs?skill=python&skill=sql");
  });

  it("finds message in nested field errors", async () => {
    const body = { address: { province: ["Tỉnh không hợp lệ."] } };
    mockFetch(jsonResponse(400, body));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error.message).toBe("Tỉnh không hợp lệ.");
    expect(error.fieldErrors).toEqual({ "address.province": "Tỉnh không hợp lệ." });
  });

  it("finds message in list of nested errors", async () => {
    const body = { experiences: [{}, { title: ["Bắt buộc."] }] };
    mockFetch(jsonResponse(400, body));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error.message).toBe("Bắt buộc.");
    expect(error.fieldErrors).toEqual({ "experiences.1.title": "Bắt buộc." });
  });

  it("uses message from array body", async () => {
    mockFetch(jsonResponse(400, ["Tin đã đóng."], "Bad Request"));
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error.message).toBe("Tin đã đóng.");
    expect(error.fieldErrors).toBeNull();
  });

  it("wraps token provider failure as 401", async () => {
    const fetch = mockFetch(jsonResponse(200, {}));
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    setTokenProvider(async () => {
      throw new Error("refresh failed");
    });
    const error = await apiGet("/api/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(401);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("calls unauthorized handler only on 401", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    mockFetch(jsonResponse(401, { detail: "Chưa đăng nhập." }));
    await expect(apiGet("/api/x")).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);

    mockFetch(new TypeError("Failed to fetch"));
    await expect(apiGet("/api/x")).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
