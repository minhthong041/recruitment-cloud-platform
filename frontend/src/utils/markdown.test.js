import { describe, expect, it } from "vitest";
import { continueList, toggleInline, toggleLines } from "./markdown.js";

/** Vùng chọn đánh dấu bằng `[` `]`; con trỏ là `|`. Trả về nội dung sau khi sửa, cùng ký hiệu. */
function run(edit, marked) {
  const start = marked.search(/[[|]/);
  const end = marked.includes("]") ? marked.indexOf("]") - 1 : start;
  const value = marked.replace(/[[\]|]/g, "");
  const change = edit(value, start, end);
  if (!change) return null;
  const next = value.slice(0, change.from) + change.text + value.slice(change.to);
  const { start: s, end: e } = change;
  return s === e ? `${next.slice(0, s)}|${next.slice(s)}` : `${next.slice(0, s)}[${next.slice(s, e)}]${next.slice(e)}`;
}
const bold = (v, s, e) => toggleInline(v, s, e, "**");
const italic = (v, s, e) => toggleInline(v, s, e, "_");
const lines = (kind) => (v, s, e) => toggleLines(v, s, e, kind);

describe("toggleInline", () => {
  it("wraps the selection and unwraps it when applied again", () => {
    expect(run(bold, "Làm [API] mới")).toBe("Làm **[API]** mới");
    expect(run(bold, "Làm **[API]** mới")).toBe("Làm [API] mới");
    expect(run(bold, "Làm [**API**] mới")).toBe("Làm [API] mới");
  });

  it("keeps spaces outside the markers", () => {
    expect(run(italic, "Làm[ API ]mới")).toBe("Làm _[API]_ mới");
  });

  it("inserts a placeholder when nothing is selected", () => {
    expect(run(bold, "Làm |")).toBe("Làm **[văn bản]**");
  });

  it("wraps each line separately, leaving list markers alone", () => {
    expect(run(bold, "[- a\n\n- b]")).toBe("[- **a**\n\n- **b**]");
  });
});

describe("toggleLines", () => {
  it("adds and removes a prefix on every selected line", () => {
    expect(run(lines("bullet"), "[a\nb]")).toBe("[- a\n- b]");
    expect(run(lines("bullet"), "[- a\n- b]")).toBe("[a\nb]");
  });

  it("switches between kinds and numbers the lines", () => {
    expect(run(lines("number"), "[- a\n\n- b]")).toBe("[1. a\n\n2. b]");
    expect(run(lines("heading"), "1. Quyền |lợi")).toBe("### Quyền lợi|");
  });

  it("works on an empty line and only on the current line", () => {
    expect(run(lines("bullet"), "a\n|")).toBe("a\n- |");
  });

  it("ignores a line the selection only touches at its start", () => {
    expect(run(lines("bullet"), "[a\n]b")).toBe("- a|\nb");
  });
});

describe("continueList", () => {
  it("starts the next item", () => {
    expect(run(continueList, "- a|")).toBe("- a\n- |");
    expect(run(continueList, "9. a|")).toBe("9. a\n10. |");
  });

  it("leaves the list on an empty item", () => {
    expect(run(continueList, "- a\n- |")).toBe("- a\n\n|");
  });

  it("does nothing outside a list or before the marker", () => {
    expect(run(continueList, "a|")).toBeNull();
    expect(run(continueList, "|- a")).toBeNull();
  });
});
