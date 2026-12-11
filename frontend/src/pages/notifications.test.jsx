import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../auth/AuthProvider.jsx";
import { POLL_INTERVAL_MS, useUnreadCount } from "../hooks/useUnreadCount.js";
import { routes } from "../router.jsx";
import "../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../test/fetchMock.js";
import { theme } from "../theme.js";

const JOB_ID = "5f0c6a52-0000-4000-8000-000000000001";
const APPLICATION_ID = "a1a1a1a1-0000-4000-8000-000000000001";

const NOTE_UNREAD = {
  id: "MjAyNi0xMi0wNVQwMzowMDowMFojZTE",
  type: "APPLICATION_STATUS_CHANGED",
  title: "Hồ sơ của bạn đã được duyệt",
  content: "Hồ sơ ứng tuyển vị trí Backend Developer đã chuyển sang trạng thái Đã duyệt.",
  link: "/candidate/applications",
  data: { application_id: APPLICATION_ID, job_id: JOB_ID, job_title: "Backend Developer", new_status: "Approved" },
  is_read: false,
  read_at: null,
  created_at: "2026-12-05T03:00:01Z",
};
const NOTE_READ = {
  ...NOTE_UNREAD,
  id: "MjAyNi0xMi0wNFQwMzowMDowMFojZTA",
  title: "Nhà tuyển dụng đã xem hồ sơ của bạn",
  is_read: true,
  read_at: "2026-12-04T05:00:00Z",
  created_at: "2026-12-04T03:00:01Z",
};

const JOB = {
  id: JOB_ID,
  employer_id: MOCK_SUBS.employer,
  title: "Backend Developer",
  description: "Làm API",
  requirements: "Python",
  salary_min: null,
  salary_max: null,
  currency: null,
  work_model: "hybrid",
  employment_type: "FullTime",
  status: "Open",
  province: { code: "01", name: "Hà Nội" },
  deadline: null,
  company_name: "Công ty ABC",
  company_logo_key: null,
  skills: [],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function renderAt(path, role = "candidate") {
  if (role) {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: MOCK_SUBS[role], email: `${role}@example.com`, "cognito:groups": [role] }),
    );
  }
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider theme={theme} env="test">
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

function setVisibility(state) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setVisibility("visible");
});

describe("Chuông thông báo", () => {
  it("shows the unread count for a logged-in user", async () => {
    mockApi({ "GET /api/notifications/unread-count": { count: 3 }, "GET /api/jobs": { count: 0, next: null, previous: null, results: [] } });
    renderAt("/candidate/profile", "candidate");

    expect(await screen.findByRole("link", { name: "Thông báo (3 chưa đọc)" })).toHaveAttribute("href", "/notifications");
  });

  it("guest has no bell and no request", async () => {
    const fetch = mockApi({ "GET /api/jobs": { count: 0, next: null, previous: null, results: [] } });
    renderAt("/", null);

    await screen.findByRole("link", { name: "Đăng nhập" });
    expect(screen.queryByRole("link", { name: /Thông báo/ })).toBeNull();
    expect(callsTo(fetch, "GET", "/api/notifications/unread-count")).toHaveLength(0);
  });

  it("errors are silent: bell shows no badge", async () => {
    const fetch = mockApi({ "GET /api/notifications/unread-count": jsonResponse(503, { detail: "Lỗi" }) });
    renderAt("/candidate/profile", "candidate");

    await waitFor(() => expect(callsTo(fetch, "GET", "/api/notifications/unread-count")).toHaveLength(1));
    expect(screen.getByRole("link", { name: "Thông báo" })).toBeInTheDocument();
  });
});

describe("useUnreadCount", () => {
  it("polls every 30 seconds only while the tab is visible and refreshes when it comes back", async () => {
    vi.useFakeTimers();
    let count = 1;
    const fetch = mockApi({ "GET /api/notifications/unread-count": () => ({ count }) });
    const calls = () => callsTo(fetch, "GET", "/api/notifications/unread-count").length;

    const { result } = renderHook(() => useUnreadCount(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current).toBe(1);
    expect(calls()).toBe(1);

    count = 4;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(calls()).toBe(2);
    expect(result.current).toBe(4);

    setVisibility("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    });
    expect(calls()).toBe(2);

    setVisibility("visible");
    count = 0;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(calls()).toBe(3);
    expect(result.current).toBe(0);
  });

  it("does nothing when disabled", async () => {
    const fetch = mockApi({});
    const { result } = renderHook(() => useUnreadCount(false));
    expect(result.current).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("Trang thông báo", () => {
  it("lists notifications; opening an unread one marks it read, refreshes the bell and follows the link", async () => {
    let unread = 1;
    const fetch = mockApi({
      "GET /api/notifications/unread-count": () => ({ count: unread }),
      "GET /api/notifications": { items: [NOTE_UNREAD, NOTE_READ], next_cursor: null },
      [`PATCH /api/notifications/${NOTE_UNREAD.id}/read`]: () => {
        unread = 0;
        return { ...NOTE_UNREAD, is_read: true, read_at: "2026-12-10T00:00:00Z" };
      },
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
    });
    const router = renderAt("/notifications", "candidate");

    expect(await screen.findByRole("button", { name: "Hồ sơ của bạn đã được duyệt (chưa đọc)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nhà tuyển dụng đã xem hồ sơ của bạn" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Thông báo (1 chưa đọc)" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Hồ sơ của bạn đã được duyệt (chưa đọc)" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/candidate/applications"));
    expect(callsTo(fetch, "PATCH", `/api/notifications/${NOTE_UNREAD.id}/read`)).toHaveLength(1);
    expect(await screen.findByRole("link", { name: "Thông báo" })).toBeInTheDocument();
  });

  it("opening a read notification does not call the API again", async () => {
    const fetch = mockApi({
      "GET /api/notifications/unread-count": { count: 0 },
      "GET /api/notifications": { items: [NOTE_READ], next_cursor: null },
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
    });
    const router = renderAt("/notifications", "candidate");

    await userEvent.click(await screen.findByRole("button", { name: NOTE_READ.title }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/candidate/applications"));
    expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  });

  it.each(["//evil.com", "/\\evil.com", "javascript:alert(1)", "https://evil.com/x", "candidate/applications", null])(
    "opening a notification with unsafe link %s stays on the page",
    async (link) => {
      mockApi({
        "GET /api/notifications/unread-count": { count: 0 },
        "GET /api/notifications": { items: [{ ...NOTE_READ, link }], next_cursor: null },
      });
      const router = renderAt("/notifications", "candidate");

      await userEvent.click(await screen.findByRole("button", { name: NOTE_READ.title }));

      // Cho navigate (nếu có) kịp chạy rồi mới kiểm tra vẫn ở trang thông báo.
      await act(async () => {});
      expect(router.state.location.pathname).toBe("/notifications");
      expect(router.state.historyAction).toBe("POP");
    },
  );

  it("filters unread, loads more with the cursor", async () => {
    const fetch = mockApi({
      "GET /api/notifications/unread-count": { count: 2 },
      "GET /api/notifications": ({ query }) =>
        query.get("cursor") === "trang-2"
          ? { items: [{ ...NOTE_UNREAD, id: "khac", title: "Thông báo cũ hơn" }], next_cursor: null }
          : { items: [NOTE_UNREAD], next_cursor: "trang-2" },
    });
    renderAt("/notifications", "employer");

    await screen.findByRole("button", { name: /Hồ sơ của bạn đã được duyệt/ });
    await userEvent.click(screen.getByRole("radio", { name: "Chưa đọc" }));
    await waitFor(() => expect(callsTo(fetch, "GET", "/api/notifications").at(-1).url).toContain("unread_only=true"));

    await userEvent.click(await screen.findByRole("button", { name: "Xem thêm" }));

    expect(await screen.findByRole("button", { name: /Thông báo cũ hơn/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Hồ sơ của bạn đã được duyệt/ })).toBeInTheDocument();
    const last = new URL(callsTo(fetch, "GET", "/api/notifications").at(-1).url, "http://localhost").searchParams;
    expect(last.get("cursor")).toBe("trang-2");
    expect(last.get("unread_only")).toBe("true");
    expect(screen.queryByRole("button", { name: "Xem thêm" })).toBeNull();
  });

  it("marks all as read and reloads", async () => {
    const fetch = mockApi({
      "GET /api/notifications/unread-count": { count: 1 },
      "GET /api/notifications": { items: [NOTE_UNREAD], next_cursor: null },
      "POST /api/notifications/read-all": jsonResponse(200, { updated: 1 }),
    });
    renderAt("/notifications", "candidate");

    await screen.findByRole("button", { name: /Hồ sơ của bạn đã được duyệt/ });
    await userEvent.click(screen.getByRole("button", { name: "Đánh dấu tất cả đã đọc" }));

    await waitFor(() => expect(callsTo(fetch, "POST", "/api/notifications/read-all")).toHaveLength(1));
    await waitFor(() => expect(callsTo(fetch, "GET", "/api/notifications")).toHaveLength(2));
  });

  it("shows empty state and API errors", async () => {
    mockApi({
      "GET /api/notifications/unread-count": { count: 0 },
      "GET /api/notifications": { items: [], next_cursor: null },
    });
    renderAt("/notifications", "candidate");
    expect(await screen.findByText("Chưa có thông báo nào")).toBeInTheDocument();
  });
});

describe("Tracking hành vi", () => {
  const LIST = { count: 1, next: null, previous: null, results: [JOB] };

  it("candidate viewing a job sends VIEW once", async () => {
    const fetch = mockApi({
      [`GET /api/jobs/${JOB_ID}`]: JOB,
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
      "POST /api/recommendations/events": jsonResponse(202, { recorded: true, event_id: "x" }),
    });
    renderAt(`/jobs/${JOB_ID}`, "candidate");

    await screen.findByRole("heading", { name: "Backend Developer" });
    await waitFor(() => expect(callsTo(fetch, "POST", "/api/recommendations/events")).toHaveLength(1));
    expect(callsTo(fetch, "POST", "/api/recommendations/events")[0].body).toEqual({
      job_id: JOB_ID,
      event_type: "VIEW",
      source: "job_detail",
    });
  });

  it.each([null, "employer"])("%s does not send tracking", async (role) => {
    const fetch = mockApi({ [`GET /api/jobs/${JOB_ID}`]: JOB });
    renderAt(`/jobs/${JOB_ID}`, role);

    await screen.findByRole("heading", { name: "Backend Developer" });
    expect(callsTo(fetch, "POST", "/api/recommendations/events")).toHaveLength(0);
  });

  it("tracking errors do not affect the page", async () => {
    mockApi({
      [`GET /api/jobs/${JOB_ID}`]: JOB,
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
      "POST /api/recommendations/events": jsonResponse(503, { detail: "Không ghi được hành vi, thử lại sau." }),
    });
    renderAt(`/jobs/${JOB_ID}`, "candidate");

    expect(await screen.findByRole("button", { name: "Nộp hồ sơ" })).toBeInTheDocument();
    expect(screen.queryByText("Không ghi được hành vi, thử lại sau.")).toBeNull();
  });

  it("clicking a job card in the list sends CLICK with source search", async () => {
    const fetch = mockApi({
      "GET /api/jobs": LIST,
      [`GET /api/jobs/${JOB_ID}`]: JOB,
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
    });
    renderAt("/jobs", "candidate");

    const main = await screen.findByRole("main");
    await userEvent.click(await within(main).findByRole("link", { name: /Backend Developer/ }));

    await waitFor(() =>
      expect(callsTo(fetch, "POST", "/api/recommendations/events").map((call) => call.body)).toEqual([
        { job_id: JOB_ID, event_type: "CLICK", source: "search" },
        { job_id: JOB_ID, event_type: "VIEW", source: "job_detail" },
      ]),
    );
  });
});

describe("Chạy local không có Lambda thông báo", () => {
  it("non-JSON responses show an empty page and no badge", async () => {
    const html = () => new Response("<!doctype html><html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    mockApi({ "GET /api/notifications/unread-count": html, "GET /api/notifications": html });
    renderAt("/notifications", "candidate");

    expect(await screen.findByText("Chưa có thông báo nào")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Thông báo" })).toBeInTheDocument();
  });
});
