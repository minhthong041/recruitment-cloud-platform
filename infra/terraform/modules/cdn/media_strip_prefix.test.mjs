// Test cho CloudFront Function bỏ tiền tố /media: chạy bằng `node --test infra/terraform/modules/cdn/`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const code = readFileSync(
  new URL("./media_strip_prefix.js", import.meta.url),
  "utf8",
);
const handler = new Function(`${code}\nreturn handler;`)();

function rewrite(uri) {
  return handler({ request: { uri, method: "GET", headers: {} } }).uri;
}

test("bỏ tiền tố /media để khớp key trong bucket ảnh", () => {
  assert.equal(
    rewrite("/media/avatars/2f0c6a1e/6b1d3c4e.png"),
    "/avatars/2f0c6a1e/6b1d3c4e.png",
  );
  assert.equal(
    rewrite("/media/logos/2f0c6a1e/6b1d3c4e.webp"),
    "/logos/2f0c6a1e/6b1d3c4e.webp",
  );
});

test("chỉ bỏ một lần, giữ nguyên phần sau", () => {
  assert.equal(rewrite("/media/media/x.png"), "/media/x.png");
});

test("đường dẫn không bắt đầu bằng /media/ giữ nguyên", () => {
  assert.equal(rewrite("/mediax/a.png"), "/mediax/a.png");
  assert.equal(rewrite("/avatars/a.png"), "/avatars/a.png");
});
