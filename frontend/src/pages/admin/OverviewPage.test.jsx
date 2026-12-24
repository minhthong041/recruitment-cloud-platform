import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import "../../test/preloadPages.js";
import { theme } from "../../theme.js";

const users = "GET /api/users/stats";
const jobs = "GET /api/jobs/stats";
const applications = "GET /api/applications/stats";
const queue = "GET /api/jobs/admin";
const stats = {
  [queue]: { count: 0, results: [] },
  [users]: { total: 30, by_role: { candidate: 23, employer: 6, admin: 1 }, active: 28, locked: 2, new_last_7_days: 4 },
  [jobs]: { total: 15, by_status: { Open: 8, Closed: 4, Draft: 2, Pending: 1, Removed: 0 } },
  [applications]: { total: 45, by_status: { Pending: 12, Reviewed: 10, Interviewing: 9, Approved: 8, Rejected: 6 } },
};

function open(path = "/admin", role = "admin") {
  sessionStorage.setItem("rcp.mockUser", JSON.stringify({ sub: MOCK_SUBS[role], "cognito:groups": [role] }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider theme={theme}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </MantineProvider>,
  );
  return userEvent.setup();
}

afterEach(() => vi.unstubAllGlobals());

it("redirects the old statistics page and shows the API counts including zero", async () => {
  mockApi(stats);
  open("/admin/stats");
  for (const [name, values] of [
    ["Tài khoản", [30, 23, 6, 1, 28, 2, 4]],
    ["Tin tuyển dụng", [15, 8, 1, 4, 2, 0]],
    ["Hồ sơ ứng tuyển", [45, 12, 10, 9, 8, 6]],
  ]) {
    const panel = within(await screen.findByRole("region", { name }));
    for (const value of values) expect(await panel.findByText(String(value))).toBeInTheDocument();
  }
});

it("keeps other panels visible and retries only the failed API", async () => {
  let failed = false;
  const fetch = mockApi({ ...stats, [jobs]: () => {
    if (failed) return stats[jobs];
    failed = true;
    return jsonResponse(503, { detail: "Tạm ngừng" });
  } });
  const user = open();
  const retry = await screen.findByRole("button", { name: "Thử lại" });
  expect(await screen.findByText("30")).toBeInTheDocument();
  expect(await screen.findByText("45")).toBeInTheDocument();
  await user.click(retry);
  expect(await screen.findByText("15")).toBeInTheDocument();
  expect(callsTo(fetch, "GET", "/api/jobs/stats")).toHaveLength(2);
  expect(callsTo(fetch, "GET", "/api/users/stats")).toHaveLength(1);
  expect(callsTo(fetch, "GET", "/api/applications/stats")).toHaveLength(1);
});

it("isolates incomplete responses and does not block on a slow API", async () => {
  mockApi({ ...stats, [users]: () => new Promise(() => {}), [applications]: { total: 45 } });
  open();
  expect(await screen.findByText("15")).toBeInTheDocument();
  expect(screen.getByLabelText("Đang tải")).toBeInTheDocument();
  expect(await screen.findByText(/Số liệu trả về chưa đầy đủ/)).toBeInTheDocument();
});

it("lists the newest pending jobs, links to each one and shows the count in the menu", async () => {
  const fetch = mockApi({
    ...stats,
    [queue]: { count: 12, results: [{ id: "9", title: "Kế toán", company_name: "ABC", status: "Pending" }] },
  });
  open();
  expect(await screen.findByRole("heading", { name: "12 tin đang chờ duyệt" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Kế toán/ })).toHaveAttribute("href", "/admin/jobs?job=9");
  expect(callsTo(fetch, "GET", "/api/jobs/admin")[0].url).toContain("status=Pending");
  expect(await screen.findByLabelText("1 tin chờ duyệt")).toBeInTheDocument();
  const accounts = within(await screen.findByRole("region", { name: "Tài khoản" }));
  expect(await accounts.findByRole("link", { name: "Đã khóa" })).toHaveAttribute("href", "/admin/accounts?is_active=false");
});

it("says so when nothing is waiting for review", async () => {
  mockApi(stats);
  open();
  expect(await screen.findByText("Không có tin nào chờ duyệt")).toBeInTheDocument();
});

it.each(["candidate", "employer"])("does not fetch statistics for %s", async (role) => {
  const fetch = mockApi(stats);
  open("/admin/stats", role);
  expect(await screen.findByText("403")).toBeInTheDocument();
  for (const path of Object.keys(stats)) expect(callsTo(fetch, "GET", path.slice(4))).toHaveLength(0);
});
