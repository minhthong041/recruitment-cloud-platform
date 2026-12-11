import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import { theme } from "../../theme.js";
import { LIMIT } from "./RecommendationsPage.jsx";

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

function renderAt(path) {
  sessionStorage.setItem(
    "rcp.mockUser",
    JSON.stringify({ sub: SUB, email: "candidate@example.com", "cognito:groups": ["candidate"] }),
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

describe("Gợi ý cho tôi", () => {
  it("shows cards with reasons and the history explanation", async () => {
    const fetch = mockApi({ "GET /api/recommendations": HISTORY });
    renderAt("/candidate/recommendations");

    const cards = await screen.findAllByTestId("recommendation");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByRole("link", { name: /Backend Developer/ })).toHaveAttribute("href", `/jobs/${JOB_ID}`);
    expect(within(cards[0]).getByText("Khớp kỹ năng bạn quan tâm: Python")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh")).toBeInTheDocument();
    expect(within(cards[1]).queryByRole("list")).toBeNull();
    expect(screen.getByText(/những việc bạn đã xem/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Thêm kỹ năng vào hồ sơ" })).toBeNull();

    const call = callsTo(fetch, "GET", "/api/recommendations")[0];
    expect(new URL(call.url, "http://localhost").searchParams.get("limit")).toBe(String(LIMIT));
    expect(call.headers.get("x-user-sub")).toBe(SUB);
  });

  it("clicking a card sends CLICK with source recommendation", async () => {
    const fetch = mockApi({
      "GET /api/recommendations": HISTORY,
      "POST /api/recommendations/events": jsonResponse(202, { recorded: true, event_id: "x" }),
    });
    renderAt("/candidate/recommendations");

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
    renderAt("/candidate/recommendations");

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
    const router = renderAt("/candidate/recommendations");

    expect(await screen.findByText(/các việc mới đăng/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Thêm kỹ năng vào hồ sơ" }));

    expect(router.state.location.pathname).toBe("/candidate/profile");
    expect(await screen.findByRole("tab", { name: "Kỹ năng", selected: true })).toBeInTheDocument();
  });

  it("empty history/profile result suggests searching", async () => {
    mockApi({ "GET /api/recommendations": { strategy: "profile", items: [] } });
    renderAt("/candidate/recommendations");

    expect(await screen.findByText("Chưa tìm thấy việc khớp với bạn")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tìm việc làm" })).toHaveAttribute("href", "/");
  });

  it("no open jobs at all shows a plain empty state", async () => {
    mockApi({ "GET /api/recommendations": { strategy: "latest", items: [] } });
    renderAt("/candidate/recommendations");

    expect(await screen.findByText("Hiện chưa có tin tuyển dụng nào đang mở")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Tìm việc làm" })).toBeNull();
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
    renderAt("/candidate/recommendations");

    expect(await screen.findByText("Job Service không phản hồi, thử lại sau.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findAllByTestId("recommendation")).toHaveLength(2);
  });
});

describe("Hồ sơ của tôi – mở tab theo ?tab=", () => {
  it("skills tab is not opened before the profile exists", async () => {
    mockApi({ "GET /api/users/me": { id: SUB, email: "candidate@example.com", role: "candidate", has_profile: false } });
    renderAt("/candidate/profile?tab=skills");

    expect(await screen.findByRole("tab", { name: "Thông tin", selected: true })).toBeInTheDocument();
  });
});
