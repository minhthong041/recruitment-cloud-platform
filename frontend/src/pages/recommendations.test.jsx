import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../auth/AuthProvider.jsx";
import { LIMIT } from "../components/RecommendedJobs.jsx";
import { routes } from "../router.jsx";
import "../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi as mockRoutes } from "../test/fetchMock.js";
import { theme } from "../theme.js";

const SUB = MOCK_SUBS.candidate;
const JOB_ID = "5f0c6a52-0000-4000-8000-000000000001";
const JOB_ID_2 = "5f0c6a52-0000-4000-8000-000000000002";

function job(id, title) {
  return {
    id,
    title,
    company_name: "Công ty TNHH ABC",
    company_logo_key: null,
    province: { code: "79", name: "Hồ Chí Minh" },
    work_model: "hybrid",
    employment_type: "FullTime",
    salary_min: "15000000.00",
    salary_max: "25000000.00",
    currency: "VND",
    deadline: null,
    skills: [{ id: 1, name: "Python", slug: "python" }],
  };
}

const HISTORY = {
  strategy: "history",
  items: [
    {
      job: job(JOB_ID, "Backend Developer"),
      score: 7.5,
      reasons: ["Khớp kỹ năng bạn quan tâm: Python", "Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh"],
    },
    { job: job(JOB_ID_2, "Data Engineer"), score: 3, reasons: [] },
  ],
};

// Trang Việc làm còn tải danh sách tin và danh mục: trả rỗng để chỉ còn phần gợi ý.
const JOBS_PAGE = {
  "GET /api/jobs": { count: 0, results: [] },
  "GET /api/jobs/provinces": [],
  "GET /api/jobs/skills": [],
  "GET /api/jobs/work-models": [],
  "GET /api/jobs/currencies": [],
};
const mockApi = (routes) => mockRoutes({ ...JOBS_PAGE, ...routes });
const RECOMMENDED = "/jobs?view=recommended";

function renderAt(path, role = "candidate") {
  if (role) {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: MOCK_SUBS[role], email: `${role}@example.com`, "cognito:groups": [role] }),
    );
  }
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

describe("Việc làm – chế độ Gợi ý cho bạn", () => {
  it("shows cards with reasons and the history explanation", async () => {
    const fetch = mockApi({ "GET /api/recommendations": HISTORY });
    renderAt(RECOMMENDED);

    const cards = await screen.findAllByTestId("recommendation");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByRole("link", { name: /Backend Developer/ })).toHaveAttribute("href", `/jobs/${JOB_ID}`);
    expect(within(cards[0]).getByText("Khớp kỹ năng bạn quan tâm: Python")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh")).toBeInTheDocument();
    expect(within(cards[1]).queryByRole("list")).toBeNull();
    expect(screen.getByText(/những việc bạn đã xem/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Thêm kỹ năng vào hồ sơ" })).toBeNull();

    // Danh sách tìm kiếm bị ẩn nên không tải (lời gọi /api/jobs còn lại là dải công ty, không có `page`).
    const searchCalls = callsTo(fetch, "GET", "/api/jobs").filter((c) =>
      new URL(c.url, "http://localhost").searchParams.has("page"),
    );
    expect(searchCalls).toHaveLength(0);

    const call = callsTo(fetch, "GET", "/api/recommendations")[0];
    expect(new URL(call.url, "http://localhost").searchParams.get("limit")).toBe(String(LIMIT));
    expect(call.headers.get("x-user-sub")).toBe(SUB);
  });

  it("clicking a card sends CLICK with source recommendation", async () => {
    const fetch = mockApi({
      "GET /api/recommendations": HISTORY,
      "POST /api/recommendations/events": jsonResponse(202, { recorded: true, event_id: "x" }),
    });
    renderAt(RECOMMENDED);

    const [first] = await screen.findAllByTestId("recommendation");
    await userEvent.click(within(first).getByRole("link", { name: /Backend Developer/ }));

    await waitFor(() =>
      expect(callsTo(fetch, "POST", "/api/recommendations/events").map((c) => c.body)).toContainEqual({
        job_id: JOB_ID,
        event_type: "CLICK",
        source: "recommendation",
      }),
    );
  });

  it("profile strategy explains it uses profile skills", async () => {
    mockApi({ "GET /api/recommendations": { ...HISTORY, strategy: "profile" } });
    renderAt(RECOMMENDED);

    expect(await screen.findByText(/kỹ năng trong hồ sơ của bạn/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Thêm kỹ năng vào hồ sơ" })).toBeNull();
  });

  it("latest strategy links to the skills tab of the profile", async () => {
    mockApi({
      "GET /api/recommendations": { ...HISTORY, strategy: "latest" },
      "GET /api/users/me": { id: SUB, email: "candidate@example.com", role: "candidate", has_profile: true },
      "GET /api/users/me/candidate-profile": { user_id: SUB, full_name: "Nguyễn Văn An" },
      "GET /api/jobs/skills": [{ id: 1, name: "Python", slug: "python" }],
      "GET /api/users/me/skills": [],
    });
    const router = renderAt(RECOMMENDED);

    expect(await screen.findByText(/các việc mới đăng/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Thêm kỹ năng vào hồ sơ" }));

    expect(router.state.location.pathname).toBe("/candidate/profile");
    expect(await screen.findByRole("tab", { name: "Kỹ năng", selected: true })).toBeInTheDocument();
  });

  it("empty result (no open jobs or all applied) suggests searching", async () => {
    mockApi({ "GET /api/recommendations": { strategy: "latest", items: [] } });
    const router = renderAt(RECOMMENDED);

    expect(await screen.findByText("Hiện chưa có việc mới để gợi ý")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Xem tất cả việc làm" }));
    expect(router.state.location.search).toBe("");
  });

  it("503 shows the error and retry reloads", async () => {
    let calls = 0;
    mockApi({
      "GET /api/recommendations": () => {
        calls += 1;
        return calls === 1
          ? jsonResponse(503, { detail: "Job Service không phản hồi, thử lại sau." })
          : HISTORY;
      },
    });
    renderAt(RECOMMENDED);

    expect(await screen.findByText("Job Service không phản hồi, thử lại sau.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findAllByTestId("recommendation")).toHaveLength(2);
  });
});

describe("Việc làm – nút chuyển chế độ", () => {
  it("candidate switches to recommendations and back", async () => {
    mockApi({ "GET /api/recommendations": HISTORY });
    const router = renderAt("/jobs");

    await userEvent.click(await screen.findByText("Gợi ý cho bạn"));
    expect(await screen.findAllByTestId("recommendation")).toHaveLength(2);
    expect(router.state.location.search).toBe("?view=recommended");

    await userEvent.click(screen.getByText("Tất cả việc làm"));
    expect(router.state.location.search).toBe("");
    expect(screen.queryByTestId("recommendation")).toBeNull();
  });

  it("old recommendations page redirects to the jobs page", async () => {
    mockApi({ "GET /api/recommendations": HISTORY });
    const router = renderAt("/candidate/recommendations");

    expect(await screen.findAllByTestId("recommendation")).toHaveLength(2);
    expect(router.state.location.pathname).toBe("/jobs");
  });

  it.each([
    ["guests", null],
    ["employers", "employer"],
  ])("%s do not see the switch", async (_, role) => {
    const fetch = mockApi({});
    renderAt(RECOMMENDED, role);

    expect(await screen.findByText("Không tìm thấy việc làm phù hợp")).toBeInTheDocument();
    expect(screen.queryByText("Gợi ý cho bạn")).toBeNull();
    expect(callsTo(fetch, "GET", "/api/recommendations")).toHaveLength(0);
  });
});

describe("Hồ sơ của tôi – mở tab theo ?tab=", () => {
  it("skills tab is not opened before the profile exists", async () => {
    mockApi({ "GET /api/users/me": { id: SUB, email: "candidate@example.com", role: "candidate", has_profile: false } });
    renderAt("/candidate/profile?tab=skills");

    expect(await screen.findByRole("tab", { name: "Thông tin", selected: true })).toBeInTheDocument();
  });
});
