import { afterEach, describe, expect, it } from "vitest";
import { forgetScrollOnNewVisit, SCROLL_STORAGE_KEY, scrollKey } from "./scroll.js";

function saved() {
  return JSON.parse(sessionStorage.getItem(SCROLL_STORAGE_KEY));
}

describe("scroll restoration keys", () => {
  afterEach(() => sessionStorage.clear());

  it("keys a fresh page load by its address, other entries by history key", () => {
    expect(scrollKey({ key: "default", pathname: "/privacy", search: "" })).toBe("default:/privacy");
    expect(scrollKey({ key: "default", pathname: "/jobs", search: "?q=go" })).toBe("default:/jobs?q=go");
    expect(scrollKey({ key: "abc123", pathname: "/privacy", search: "" })).toBe("abc123");
  });

  it("typing an address forgets the old position of that address only", () => {
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify({ "default:/about": 1800, "default:/jobs": 500, x1: 90 }));

    forgetScrollOnNewVisit({ location: { pathname: "/about", search: "" }, navigationType: "navigate" });

    expect(saved()).toEqual({ "default:/jobs": 500, x1: 90 });
  });

  it.each(["reload", "back_forward"])("keeps the position on %s", (navigationType) => {
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify({ "default:/about": 1800 }));

    forgetScrollOnNewVisit({ location: { pathname: "/about", search: "" }, navigationType });

    expect(saved()).toEqual({ "default:/about": 1800 });
  });

  it("ignores broken saved data", () => {
    sessionStorage.setItem(SCROLL_STORAGE_KEY, "{oops");

    expect(() =>
      forgetScrollOnNewVisit({ location: { pathname: "/about", search: "" }, navigationType: "navigate" }),
    ).not.toThrow();
  });
});
