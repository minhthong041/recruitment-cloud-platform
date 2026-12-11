// Tải lại trang khi không tải được chunk của một trang lazy-load.
//
// Mỗi lần deploy, workflow deploy-frontend xóa các file trong assets/ của bản cũ (s3 sync --delete). Tab đang
// mở bản cũ chuyển sang trang chưa tải thì gọi chunk không còn nữa, và Vite phát sự kiện `vite:preloadError`.
// Tải lại trang sẽ lấy index.html mới cùng các chunk mới. Chỉ tải lại một lần mỗi RELOAD_WINDOW_MS để không
// lặp vô hạn khi chunk vẫn lỗi; đang mất mạng (navigator.onLine) hoặc quá giới hạn thì để lỗi đi tiếp tới trang lỗi của router
// (pages/RouteErrorPage.jsx, có nút "Tải lại").

export const RELOAD_STORAGE_KEY = "rcp.chunkReloadAt";
export const RELOAD_WINDOW_MS = 10_000;

/** Trạng thái của một trang đang chạy: đã gọi reload() thì chờ trang tải lại, không xử lý lỗi nào nữa. */
export function createReloadState() {
  return { reloading: false };
}

const pageState = createReloadState();

export function handleChunkLoadError(
  event,
  {
    storage = window.sessionStorage,
    reload = () => window.location.reload(),
    now = Date.now(),
    state = pageState,
    online = window.navigator.onLine,
  } = {},
) {
  // Một trang có thể phát nhiều sự kiện (mỗi file phụ thuộc lỗi một lần, cộng chunk của trang).
  // Đã gọi reload() thì chặn mọi sự kiện sau, để trang lỗi không chớp lên trước khi trang tải lại xong.
  if (state.reloading) {
    event.preventDefault();
    return true;
  }
  // Mất mạng thì lỗi không do deploy mới: tải lại chỉ ra trang báo mất mạng của trình duyệt, mất cả header lẫn
  // nút "Tải lại" của app. Để lỗi tới trang lỗi của router; lần mở trang sau sẽ tải lại chunk (router.jsx, lazyPage).
  if (!online) return false;
  try {
    const last = Number(storage.getItem(RELOAD_STORAGE_KEY)) || 0;
    if (last && now - last < RELOAD_WINDOW_MS) return false;
    storage.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // sessionStorage bị chặn: không nhớ được lần tải lại trước (biến trong bộ nhớ cũng mất khi trang tải lại),
    // nên không tự tải lại để tránh lặp vô hạn; trang lỗi có nút "Tải lại" cho người dùng.
    return false;
  }
  state.reloading = true;
  event.preventDefault();
  reload();
  return true;
}

export function reloadOnChunkLoadError(target = window) {
  target.addEventListener("vite:preloadError", (event) => handleChunkLoadError(event));
}
