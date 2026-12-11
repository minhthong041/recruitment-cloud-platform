import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { setIdentityHeadersProvider, setTokenProvider, setUnauthorizedHandler } from "../api/client.js";

// Mantine cần các API trình duyệt mà jsdom không có.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

window.HTMLElement.prototype.scrollIntoView ??= () => {};
// jsdom không cuộn được (in lỗi "Not implemented"); ScrollRestoration của layout gọi hàm này mỗi lần đổi trang.
window.scrollTo = () => {};

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  setTokenProvider(null);
  setUnauthorizedHandler(null);
  setIdentityHeadersProvider(null);
});
