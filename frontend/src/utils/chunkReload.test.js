import { describe, expect, it, vi } from "vitest";
import {
  createReloadState,
  handleChunkLoadError,
  RELOAD_STORAGE_KEY,
  RELOAD_WINDOW_MS,
  reloadOnChunkLoadError,
} from "./chunkReload.js";

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    data,
  };
}

describe("handleChunkLoadError", () => {
  it("reloads once and remembers when", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const event = { preventDefault: vi.fn() };

    expect(handleChunkLoadError(event, { storage, reload, now: 50_000, state: createReloadState() })).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(storage.data[RELOAD_STORAGE_KEY]).toBe("50000");
  });

  it("does not loop when the chunk still fails right after reloading", () => {
    const storage = memoryStorage({ [RELOAD_STORAGE_KEY]: "50000" });
    const reload = vi.fn();
    const event = { preventDefault: vi.fn() };

    expect(
      handleChunkLoadError(event, {
        storage,
        reload,
        now: 50_000 + RELOAD_WINDOW_MS - 1,
        state: createReloadState(),
      }),
    ).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("reloads again after the window has passed", () => {
    const storage = memoryStorage({ [RELOAD_STORAGE_KEY]: "50000" });
    const reload = vi.fn();

    const state = createReloadState();
    expect(
      handleChunkLoadError({ preventDefault() {} }, { storage, reload, now: 50_000 + RELOAD_WINDOW_MS, state }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("blocks every later event once a reload has started", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const state = createReloadState();
    const first = { preventDefault: vi.fn() };
    const second = { preventDefault: vi.fn() };

    expect(handleChunkLoadError(first, { storage, reload, now: 50_000, state })).toBe(true);
    expect(handleChunkLoadError(second, { storage, reload, now: 50_001, state })).toBe(true);
    expect(second.preventDefault).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does not reload while offline, so the router error page stays in the app", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const event = { preventDefault: vi.fn() };

    expect(
      handleChunkLoadError(event, { storage, reload, now: 50_000, state: createReloadState(), online: false }),
    ).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    // Không ghi lại lần tải lại: có mạng lại thì lỗi do deploy mới vẫn được tải lại ngay.
    expect(storage.data[RELOAD_STORAGE_KEY]).toBeUndefined();
  });

  it("does not reload when sessionStorage is blocked, so it cannot loop", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const reload = vi.fn();
    const event = { preventDefault: vi.fn() };

    expect(handleChunkLoadError(event, { storage, reload, now: 1, state: createReloadState() })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});

describe("reloadOnChunkLoadError", () => {
  it("listens for Vite's preload error event", () => {
    const target = { addEventListener: vi.fn() };
    reloadOnChunkLoadError(target);
    expect(target.addEventListener).toHaveBeenCalledWith("vite:preloadError", expect.any(Function));
  });
});
