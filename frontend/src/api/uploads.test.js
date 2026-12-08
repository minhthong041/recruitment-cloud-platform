import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, jsonResponse, mockApi } from "../test/fetchMock.js";
import { setIdentityHeadersProvider } from "./client.js";
import { mediaUrl, uploadFile, validateUpload } from "./uploads.js";

const S3_URL = "https://recruitment-cv.s3.ap-southeast-1.amazonaws.com/";
const TICKET = {
  key: "cv/00000000-0000-4000-8000-000000000001/abc.pdf",
  url: S3_URL,
  fields: { key: "cv/00000000-0000-4000-8000-000000000001/abc.pdf", "Content-Type": "application/pdf", policy: "p", "x-amz-signature": "s" },
  max_size_bytes: 5242880,
  expires_in: 300,
  public_url: null,
};

function pdf(size = 10, name = "cv.pdf") {
  return new File([new Uint8Array(size)], name, { type: "application/pdf" });
}

afterEach(() => vi.unstubAllGlobals());

describe("validateUpload", () => {
  it("checks type and size per purpose", () => {
    expect(validateUpload("cv", pdf())).toBeNull();
    expect(validateUpload("cv", null)).toBe("Chưa chọn file.");
    expect(validateUpload("cv", new File(["x"], "a.png", { type: "image/png" }))).toMatch(/Định dạng/);
    expect(validateUpload("cv", pdf(0))).toBe("File rỗng.");
    expect(validateUpload("cv", pdf(5 * 1024 * 1024 + 1))).toMatch(/quá lớn/);
    expect(validateUpload("avatar", new File(["x"], "a.webp", { type: "image/webp" }))).toBeNull();
    expect(validateUpload("avatar", new File([new Uint8Array(2 * 1024 * 1024 + 1)], "a.png", { type: "image/png" }))).toMatch(/quá lớn/);
  });
});

describe("uploadFile", () => {
  it("gets a ticket then posts fields and file (last) to S3 without identity headers", async () => {
    const fetch = mockApi({
      "POST /api/applications/uploads": TICKET,
      [`POST ${S3_URL}`]: new Response(null, { status: 204 }),
    });
    setIdentityHeadersProvider(() => ({ "x-user-sub": "s" }));
    const file = pdf();

    const result = await uploadFile("cv", file);

    expect(result).toEqual({ key: TICKET.key, publicUrl: null });
    expect(callsTo(fetch, "POST", "/api/applications/uploads")[0].body).toEqual({ purpose: "cv", content_type: "application/pdf" });
    const [url, init] = fetch.mock.calls[1];
    expect(url).toBe(S3_URL);
    expect(init.headers).toBeUndefined();
    const entries = [...init.body.entries()];
    expect(entries.map(([name]) => name)).toEqual([...Object.keys(TICKET.fields), "file"]);
    expect(entries.at(-1)[1]).toBeInstanceOf(File);
  });

  it("rejects invalid file before asking for a ticket", async () => {
    const fetch = mockApi({});
    await expect(uploadFile("cv", pdf(0))).rejects.toMatchObject({ status: 400, fieldErrors: { file: "File rỗng." } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("turns S3 rejection into ApiError", async () => {
    mockApi({
      "POST /api/applications/uploads": TICKET,
      [`POST ${S3_URL}`]: new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }),
    });
    await expect(uploadFile("cv", pdf())).rejects.toMatchObject({ status: 403, name: "ApiError" });
  });

  it("passes service errors through", async () => {
    mockApi({ "POST /api/applications/uploads": jsonResponse(503, { detail: "Chưa cấu hình bucket lưu file." }) });
    await expect(uploadFile("cv", pdf())).rejects.toMatchObject({ status: 503, message: "Chưa cấu hình bucket lưu file." });
  });
});

describe("mediaUrl", () => {
  it("joins base and key", () => {
    expect(mediaUrl("avatars/a/b.png", "https://d1.cloudfront.net/")).toBe("https://d1.cloudfront.net/avatars/a/b.png");
    expect(mediaUrl(null, "https://d1.cloudfront.net")).toBeNull();
    expect(mediaUrl("avatars/a/b.png", "")).toBeNull();
  });
});
