import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tải dữ liệu bằng `load(signal)` khi mount và mỗi khi `deps` đổi.
 * Trả { data, error, loading, reload, setData }. Request cũ bị hủy (AbortController) khi tải lại
 * hoặc khi rời trang, nên kết quả cũ không ghi đè kết quả mới.
 */
export function useApiData(load, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, error: null, loading: true }));
    loadRef
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ data: null, error, loading: false });
      });
    return () => controller.abort();
    // `load` đọc qua ref nên không nằm trong deps: người gọi liệt kê giá trị mà load phụ thuộc.
  }, [version, ...deps]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback(
    (updater) =>
      setState((prev) => ({
        ...prev,
        data: typeof updater === "function" ? updater(prev.data) : updater,
      })),
    [],
  );

  return { ...state, reload, setData };
}
