// Test cho CloudFront Function: chạy bằng `node --test infra/terraform/modules/cdn/`.
// File Function không export gì (runtime cloudfront-js-2.0), nên đọc code rồi lấy hàm handler.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const code = readFileSync(new URL("./spa_rewrite.js", import.meta.url), "utf8");
const handler = new Function(`${code}\nreturn handler;`)();

function rewrite(uri) {
  return handler({ request: { uri, method: "GET", headers: {} } }).uri;
}

test("giữ nguyên trang gốc để default_root_object xử lý", () => {
  assert.equal(rewrite("/"), "/");
});

test("đường dẫn của React Router trả index.html", () => {
  assert.equal(rewrite("/jobs/123"), "/index.html");
  assert.equal(rewrite("/employer/jobs/5f0c6a52-0000-4000-8000-000000000001/edit"), "/index.html");
  assert.equal(rewrite("/candidate/profile/"), "/index.html");
});

test("file tĩnh giữ nguyên", () => {
  assert.equal(rewrite("/assets/index-abc.js"), "/assets/index-abc.js");
  assert.equal(rewrite("/favicon.ico"), "/favicon.ico");
});

test("đoạn cuối có dấu chấm được coi là file (chấp nhận: ID của dự án là UUID)", () => {
  assert.equal(rewrite("/jobs/v1.2"), "/jobs/v1.2");
});
