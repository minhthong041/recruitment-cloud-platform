import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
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

// Số hồ sơ theo tin và trạng thái ("" = tất cả); tin A: 10 = 3 chờ xem + 2 đang xử lý + 4 duyệt + 1 từ chối.
const COUNTS = {
  [JOB_A]: { "": 10, Pending: 3, Approved: 4, Rejected: 1 },
  [JOB_B]: { "": 0, Pending: 0, Approved: 0, Rejected: 0 },
};
const received = ({ query }) => ({ count: COUNTS[query.get("job_id")][query.get("status") ?? ""], results: [] });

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

describe("employer dashboard", () => {
  it("shows application counts by status for each job", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": received,
    });
    renderAt("/employer/dashboard");

    const row = (await screen.findByText("Backend Developer")).closest("tr");
    await waitFor(() => expect(within(row).getByLabelText("3 hồ sơ chờ xem")).toBeInTheDocument());
    expect(within(row).getByLabelText("10 hồ sơ của tin này")).toBeInTheDocument();
    expect(within(row).getByText("2")).toBeInTheDocument(); // đang xử lý = 10 - 3 - 4 - 1
    expect(within(row).getByLabelText("4 hồ sơ đã duyệt")).toBeInTheDocument();
    expect(within(row).getByLabelText("1 hồ sơ bị từ chối")).toBeInTheDocument();

    const statuses = callsTo(fetch, "GET", "/api/applications/received")
      .map((call) => new URL(call.url, "http://localhost").searchParams)
      .filter((query) => query.get("job_id") === JOB_A)
      .map((query) => query.get("status") ?? "");
    expect(statuses.sort()).toEqual(["", "Approved", "Pending", "Rejected"]);
  });

  it("does not count applications of a draft job", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": received,
    });
    renderAt("/employer/dashboard");
    expect(await screen.findByText("Tin nháp chưa nhận hồ sơ.")).toBeInTheDocument();
    const jobIds = callsTo(fetch, "GET", "/api/applications/received").map((c) =>
      new URL(c.url, "http://localhost").searchParams.get("job_id"),
    );
    expect(jobIds).not.toContain(JOB_DRAFT);
  });

  it("links a count to the application list filtered by job and status (kept in the URL)", async () => {
    mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": received,
    });
    const router = renderAt("/employer/dashboard");
    await userEvent.click(await screen.findByLabelText("4 hồ sơ đã duyệt"));
    expect(router.state.location.pathname).toBe("/employer/applications");
    expect(router.state.location.search).toBe(`?job_id=${JOB_A}&status=Approved`);
  });

  it("links the total to the job's list without a status filter", async () => {
    mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": received,
    });
    const router = renderAt("/employer/dashboard");
    await userEvent.click(await screen.findByLabelText("10 hồ sơ của tin này"));
    expect(router.state.location.search).toBe(`?job_id=${JOB_A}`);
  });

  it("shows a row error when counting fails but keeps other rows", async () => {
    mockApi({
      "GET /api/jobs/mine": JOBS,
      "GET /api/applications/received": ({ query }) =>
        query.get("job_id") === JOB_A ? jsonResponse(503, { detail: "Application Service lỗi" }) : received({ query }),
    });
    renderAt("/employer/dashboard");
    expect(await screen.findByText(/Không tải được số hồ sơ/)).toBeInTheDocument();
    expect(screen.getByText("Frontend Developer")).toBeInTheDocument();
  });

  it("shows empty state when the employer has no jobs", async () => {
    mockApi({ "GET /api/jobs/mine": page([]) });
    renderAt("/employer/dashboard");
    expect(await screen.findByText("Chưa có tin nào")).toBeInTheDocument();
  });

  it("shows an error with retry when jobs fail to load", async () => {
    mockApi({ "GET /api/jobs/mine": jsonResponse(503, { detail: "Job Service lỗi" }) });
    renderAt("/employer/dashboard");
    expect(await screen.findByText(/Job Service lỗi/)).toBeInTheDocument();
  });

  it("keeps the page number in the URL", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": ({ query }) =>
        query.get("page") === "2" ? page([{ id: JOB_B, title: "Frontend Developer", status: "Closed" }], 11) : page([], 11),
      "GET /api/applications/received": received,
    });
    renderAt("/employer/dashboard?page=2");
    expect(await screen.findByText("Frontend Developer")).toBeInTheDocument();
    const [call] = callsTo(fetch, "GET", "/api/jobs/mine");
    const query = new URL(call.url, "http://localhost").searchParams;
    expect(query.get("page")).toBe("2");
    expect(query.get("page_size")).toBe("10");
  });

  it("candidate cannot open the employer dashboard", async () => {
    const fetch = mockApi({});
    renderAt("/employer/dashboard", "candidate");
    await waitFor(() => expect(screen.queryByText("Tổng quan hồ sơ")).not.toBeInTheDocument());
    expect(callsTo(fetch, "GET", "/api/jobs/mine")).toHaveLength(0);
  });
});
