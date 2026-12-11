// Vị trí cuộn cho <ScrollRestoration> của react-router.
//
// Mỗi lần tải trang mới (gõ địa chỉ, tải lại, mở link từ ngoài) react-router gán khóa lịch sử "default",
// nên mặc định mọi lần tải trang trong cùng tab dùng chung một vị trí đã lưu: gõ địa chỉ trang khác thì
// trang đó mở ở giữa hoặc cuối. Ở đây khóa "default" được lưu theo địa chỉ, và khi tải trang bằng cách
// gõ địa chỉ hay mở link thì bỏ vị trí cũ của địa chỉ đó; chỉ khi tải lại hoặc Quay lại mới giữ chỗ cũ.

export const SCROLL_STORAGE_KEY = "react-router-scroll-positions";

const FRESH_KEY = "default";

function freshKey(location) {
  return `${FRESH_KEY}:${location.pathname}${location.search}`;
}

export function scrollKey(location) {
  return location.key === FRESH_KEY ? freshKey(location) : location.key;
}

export function forgetScrollOnNewVisit({
  storage = window.sessionStorage,
  location = window.location,
  navigationType = performance.getEntriesByType?.("navigation")?.[0]?.type,
} = {}) {
  if (navigationType !== "navigate") return;
  try {
    const positions = JSON.parse(storage.getItem(SCROLL_STORAGE_KEY) || "{}");
    delete positions[freshKey(location)];
    storage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // sessionStorage bị chặn hoặc dữ liệu hỏng: bỏ qua, trang vẫn chạy.
  }
}
