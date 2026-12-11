// Tải lại trang khi không tải được chunk của một trang lazy-load.
//
// Mỗi lần deploy, workflow deploy-frontend xóa các file trong assets/ của bản cũ (s3 sync --delete). Tab đang
// mở bản cũ chuyển sang trang chưa tải thì gọi chunk không còn nữa, và Vite phát sự kiện `vite:preloadError`.
// Tải lại trang sẽ lấy index.html mới cùng các chunk mới. Chỉ tải lại một lần mỗi RELOAD_WINDOW_MS để không
// lặp vô hạn khi lỗi do mất mạng; quá giới hạn thì để lỗi đi tiếp tới trang lỗi của router
// (pages/RouteErrorPage.jsx, có nút "Tải lại").

export const RELOAD_STORAGE_KEY = "rcp.chunkReloadAt";
export const RELOAD_WINDOW_MS = 10_000;

export function handleChunkLoadError(
  event,
  { storage = window.sessionStorage, reload = () => window.location.reload(), now = Date.now() } = {},
) {
  let last = 0;
  try {
    last = Number(storage.getItem(RELOAD_STORAGE_KEY)) || 0;
  } catch {
    // sessionStorage bị chặn: vẫn tải lại, chấp nhận không chống lặp được.
  }
  if (last && now - last < RELOAD_WINDOW_MS) return false;
  try {
    storage.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // như trên
  }
  event.preventDefault();
  reload();
  return true;
}

export function reloadOnChunkLoadError(target = window) {
  target.addEventListener("vite:preloadError", (event) => handleChunkLoadError(event));
}
