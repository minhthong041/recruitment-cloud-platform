import { describe, expect, it } from "vitest";
import { formatVnDateTime, fromVnInputValue, toVnInputValue } from "./format.js";

describe("giờ Việt Nam cho lịch phỏng vấn", () => {
  it("hiển thị giờ UTC theo giờ VN (UTC+7)", () => {
    expect(formatVnDateTime("2026-12-28T02:00:00Z")).toBe("Thứ Hai, 28/12/2026 09:00");
    // 18:30 UTC đã sang ngày hôm sau ở VN.
    expect(formatVnDateTime("2026-12-27T18:30:00Z")).toBe("Thứ Hai, 28/12/2026 01:30");
    expect(formatVnDateTime(null)).toBe("");
    expect(formatVnDateTime("abc")).toBe("");
  });

  it("đổi qua lại giữa ISO và ô datetime-local theo giờ VN", () => {
    expect(toVnInputValue("2026-12-28T02:00:00Z")).toBe("2026-12-28T09:00");
    expect(toVnInputValue("2026-12-27T18:30:00+00:00")).toBe("2026-12-28T01:30");
    expect(fromVnInputValue("2026-12-28T09:00")).toBe("2026-12-28T09:00:00+07:00");
    expect(new Date(fromVnInputValue("2026-12-28T09:00")).toISOString()).toBe("2026-12-28T02:00:00.000Z");
    expect(fromVnInputValue("")).toBeNull();
    expect(fromVnInputValue("2026-13-40T09:00")).toBeNull();
  });
});
