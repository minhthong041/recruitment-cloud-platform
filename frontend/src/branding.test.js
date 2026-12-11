import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Vitest chạy trong thư mục frontend.
const root = `${process.cwd()}/`;
const html = readFileSync(`${root}index.html`, "utf8");

describe("Tên web và biểu tượng tab", () => {
  it("title is JobStream, the old name is gone", () => {
    expect(html).toContain("<title>JobStream</title>");
    expect(html).not.toContain("Recruitment Cloud");
  });

  it("every icon declared in index.html exists in public/", () => {
    const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="\/([^"]+)"/g)].map((m) => m[1]);
    expect(icons).toEqual(expect.arrayContaining(["favicon.ico", "favicon-32x32.png", "apple-touch-icon.png"]));
    for (const icon of [...icons, "logo.png"]) {
      expect(existsSync(`${root}public/${icon}`), icon).toBe(true);
    }
  });
});
