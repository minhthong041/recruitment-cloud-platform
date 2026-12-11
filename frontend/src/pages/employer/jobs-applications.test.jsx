import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import "../../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import { theme } from "../../theme.js";

const JOB_A = "5f0c6a52-0000-4000-8000-00000000000a";
const JOB_B = "5f0c6a52-0000-4000-8000-00000000000b";
const JOB_DRAFT = "5f0c6a52-0000-4000-8000-00000000000c";
const page = (results, count = results.length) => ({ count, next: null, previous: null, results });
const JOBS = page([
  { id: JOB_A, title: "Backend Developer", status: "Open" },
  { id: JOB_B, title: "Frontend Developer", status: "Closed" },
  { id: JOB_DRAFT, title: "Tin nháp", status: "Draft" },
]);

const app = (jobId, status) => ({ id: `${jobId}-${status}-${Math.random()}`, job_id: jobId, status });
// Tin A: 10 hồ sơ = 3 chờ xem + 2 đang xử lý (1 Reviewed, 1 Interviewing) + 4 đã duyệt + 1 từ chối.
const APPS_A = [...Array(3).fill("Pending"), "Reviewed", "Interviewing", ...Array(4).fill("Approved"), "Rejected"].map(
  (status) => app(JOB_A, status),
);
const received = ({ query }) => {
  const results = query.get("job_id") === JOB_A ? APPS_A : [];
  const status = query.get("status");
  const matching = status ? results.filter((a) => a.status === status) : results;
  return { count: matching.length, next: null, previous: null, results: matching.slice(0, Number(query.get("page_size"))) };
};

function renderAt(path, role = "employer") {
  sessionStorage.setItem(
    "rcp.mockUser",
    JSON.stringify({ sub: MOCK_SUBS[role], email: `${role}@example.com`, "cognito:groups": [role] }),
  );
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider theme={theme}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

afterEach(() => vi.unstubAllGlobals());

describe("Tin của tôi: số hồ sơ theo trạng thái", () => {
  it("shows application counts by status for each job with one request per job", async () => {
    const fetch = mockApi({ "GET /api/jobs/mine": JOBS, "GET /api/applications/received": received });
    renderAt("/employer/jobs");

    const row = (await screen.findByText("Backend Developer")).closest("li");
    await waitFor(() => expect(within(row).getByLabelText("3 hồ sơ chờ xem")).toBeInTheDocument());
    expect(within(row).getByLabelText("10 hồ sơ của tin này")).toBeInTheDocument();
    expect(within(row).getByText("2")).toBeInTheDocument(); // đang xử lý = Reviewed + Interviewing
    expect(within(row).getByLabelText("4 hồ sơ đã duyệt")).toBeInTheDocument();
    expect(within(row).getByLabelText("1 hồ sơ bị từ chối")).toBeInTheDocument();
    expect(within(row).getByRole("img", { name: /3 chờ xem, 2 đang xử lý, 4 đã duyệt, 1 bị từ chối/ })).toBeInTheDocument();

    const forJobA = callsTo(fetch, "GET", "/api/applications/received").filter(
      (c) => new URL(c.url, "http://localhost").searchParams.get("job_id") === JOB_A,
    );
    expect(forJobA).toHaveLength(1);
  });

  it("counts each status separately when a job has more applications than one request returns", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": page([{ id: JOB_A, title: "Backend Developer", status: "Open" }]),
      "GET /api/applications/received": ({ query }) => {
        const status = query.get("status");
        const counts = { "": 120, Pending: 60, Approved: 40, Rejected: 10 };
        const results = status ? [] : Array(50).fill(app(JOB_A, "Pending"));
        return { count: counts[status ?? ""], next: null, previous: null, results };
      },
    });
    renderAt("/employer/jobs");
    const row = (await screen.findByText("Backend Developer")).closest("li");
    await waitFor(() => expect(within(row).getByLabelText("60 hồ sơ chờ xem")).toBeInTheDocument());
    expect(within(row).getByLabelText("120 hồ sơ của tin này")).toBeInTheDocument();
    expect(within(row).getByText("10", { selector: "span" })).toBeInTheDocument(); // đang xử lý = 120 - 60 - 40 - 10
    expect(callsTo(fetch, "GET", "/api/applications/received")).toHaveLength(4);
  });

  it("does not count applications of a draft job", async () => {
    const fetch = mockApi({ "GET /api/jobs/mine": JOBS, "GET /api/applications/received": received });
    renderAt("/employer/jobs");
    expect(await screen.findByText("Tin nháp chưa nhận hồ sơ.")).toBeInTheDocument();
    const jobIds = callsTo(fetch, "GET", "/api/applications/received").map((c) =>
      new URL(c.url, "http://localhost").searchParams.get("job_id"),
    );
    expect(jobIds).not.toContain(JOB_DRAFT);
  });

  it("links a count to the application list filtered by job and status (kept in the URL)", async () => {
    mockApi({ "GET /api/jobs/mine": JOBS, "GET /api/applications/received": received });
    const router = renderAt("/employer/jobs");
    await userEvent.click(await screen.findByLabelText("4 hồ sơ đã duyệt"));
    expect(router.state.location.pathname).toBe("/employer/applications");
    expect(router.state.location.search).toBe(`?job_id=${JOB_A}&status=Approved`);
  });

  it("links the total to the job's list without a status filter", async () => {
    mockApi({ "GET /api/jobs/mine": JOBS, "GET /api/applications/received": received });
    const router = renderAt("/employer/jobs");
    await userEvent.click(await screen.findByLabelText("10 hồ sơ của tin này"));
    expect(router.state.location.search).toBe(`?job_id=${JOB_A}`);
  });

  it("shows a row error when counting fails but keeps other rows and their actions", async () => {
    mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": ({ query }) =>
        query.get("job_id") === JOB_A ? jsonResponse(503, { detail: "Application Service lỗi" }) : received({ query }),
    });
    renderAt("/employer/jobs");
    expect(await screen.findByText(/Không tải được số hồ sơ/)).toBeInTheDocument();
    expect(screen.getByText("Frontend Developer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Thao tác với tin Backend Developer/ })).toBeEnabled();
  });

  it("says so when a job has no applications", async () => {
    mockApi({ "GET /api/jobs/mine": JOBS, "GET /api/applications/received": received });
    renderAt("/employer/jobs");
    const row = (await screen.findByText("Frontend Developer")).closest("li");
    expect(await within(row).findByText("Chưa có hồ sơ")).toBeInTheDocument();
  });

  it("has no separate dashboard route", async () => {
    mockApi({});
    renderAt("/employer/dashboard");
    expect(await screen.findByText("Không tìm thấy trang")).toBeInTheDocument();
  });
});
