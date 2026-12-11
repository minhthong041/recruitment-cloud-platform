import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../auth/AuthProvider.jsx";
import { routes } from "../router.jsx";
import "../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../test/fetchMock.js";
import { theme } from "../theme.js";
import { safeHttpUrl } from "../utils/format.js";
import { daysUntilDeadline, isAcceptingApplications, isNewJob, timeAgo, todayInVietnam } from "../utils/jobs.js";
import { PAGE_SIZE } from "./JobsPage.jsx";

const EMPLOYER = MOCK_SUBS.employer;
const CATALOG = {
  "GET /api/jobs/provinces": [
    { code: "01", name: "Hà Nội" },
    { code: "79", name: "TP. Hồ Chí Minh" },
  ],
  "GET /api/jobs/skills": [
    { id: 1, name: "Python", slug: "python" },
    { id: 2, name: "SQL", slug: "sql" },
  ],
  "GET /api/jobs/work-models": [{ id: 1, name: "hybrid" }, { id: 2, name: "remote" }],
  "GET /api/jobs/currencies": [{ id: 1, code: "VND", name: "Việt Nam đồng" }, { id: 2, code: "USD", name: "Đô la Mỹ" }],
};
const JOB = {
  id: "5f0c6a52-0000-4000-8000-000000000001",
  employer_id: EMPLOYER,
  title: "Backend Developer",
  description: "Làm API\nViết test",
  requirements: "Python",
  salary_min: "15000000.00",
  salary_max: "25000000.00",
  currency: "VND",
  work_model: "hybrid",
  employment_type: "FullTime",
  status: "Open",
  province: { code: "01", name: "Hà Nội" },
  deadline: null,
  company_name: "Công ty ABC",
  company_logo_key: null,
  skills: [{ id: 1, name: "Python", slug: "python" }],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const COMPANY = {
  user_id: EMPLOYER,
  company_name: "Công ty ABC",
  description: "Công ty phần mềm",
  website: "https://abc.vn",
  logo_key: null,
  updated_at: null,
};
const page = (results, count = results.length) => ({ count, next: null, previous: null, results });

function renderAt(path, role) {
  if (role) {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: MOCK_SUBS[role], email: `${role}@example.com`, "cognito:groups": [role] }),
    );
  }
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    // env="test": tắt ẩn khung xổ khi nút "khuất" (jsdom không có kích thước thật).
    <MantineProvider theme={theme} env="test">
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

// Danh sách việc làm; bỏ qua request lấy mẫu cho khung "Công ty nổi bật" (page_size khác PAGE_SIZE).
const listCalls = (fetch) =>
  callsTo(fetch, "GET", "/api/jobs").filter(
    (call) => new URL(call.url, "http://localhost").searchParams.get("page_size") === String(PAGE_SIZE),
  );
const lastJobsQuery = (fetch) => new URL(listCalls(fetch).at(-1).url, "http://localhost").searchParams;

afterEach(() => vi.unstubAllGlobals());

describe("Danh sách việc làm", () => {
  it("guest sees jobs with count and links to detail", async () => {
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    renderAt("/jobs");

    expect(await screen.findByTestId("job-count")).toHaveTextContent("1 việc làm phù hợp");
    expect(screen.getByRole("link", { name: /Backend Developer/ })).toHaveAttribute("href", `/jobs/${JOB.id}`);
    const query = lastJobsQuery(fetch);
    expect(query.get("page")).toBe("1");
    expect(query.get("page_size")).toBe(String(PAGE_SIZE));
    expect(query.has("currency")).toBe(false);
  });

  it("job card shows short salary, province, deadline and at most 3 skills", async () => {
    const skills = ["Python", "SQL", "Docker", "AWS"].map((name, i) => ({ id: i + 1, name, slug: name.toLowerCase() }));
    const job = { ...JOB, salary_min: "20000000.00", salary_max: "30000000.00", skills, deadline: "2099-01-01" };
    mockApi({ ...CATALOG, "GET /api/jobs": page([job], 1) });
    renderAt("/jobs");

    const card = await screen.findByRole("link", { name: /Backend Developer/ });
    expect(card).toHaveTextContent("20 – 30 triệu");
    expect(card).toHaveTextContent("Hà Nội");
    expect(card).toHaveTextContent(/Còn \d+ ngày/);
    expect(card).toHaveTextContent("Docker");
    expect(card).not.toHaveTextContent("AWS");
    expect(card).toHaveTextContent("+1");
    expect(within(card).queryByText("Xem chi tiết")).toBeNull();
    expect(within(card).queryByText("Toàn thời gian")).toBeNull();
  });

  it("shows featured companies ranked by number of open jobs, linking to the company page", async () => {
    const other = { ...JOB, id: "5f0c6a52-0000-4000-8000-000000000002", employer_id: "other-employer", company_name: "Công ty XYZ" };
    mockApi({ ...CATALOG, "GET /api/jobs": page([other, JOB, { ...JOB, id: "5f0c6a52-0000-4000-8000-000000000003" }], 3) });
    renderAt("/jobs");

    const strip = await screen.findByRole("region", { name: "Công ty đang tuyển nhiều" });
    const links = within(strip).getAllByRole("link");
    expect(links.length).toBeLessThanOrEqual(3);
    expect(links[0]).toHaveTextContent("Công ty ABC");
    expect(links[0]).toHaveTextContent("2 việc làm");
    expect(links[0]).toHaveAttribute("href", `/companies/${EMPLOYER}`);
    expect(links[1]).toHaveAttribute("href", "/companies/other-employer");
  });

  it("featured strip hides when the latest-jobs request fails, the list still shows", async () => {
    mockApi({
      ...CATALOG,
      "GET /api/jobs": ({ query }) =>
        query.get("page_size") === String(PAGE_SIZE) ? page([JOB], 1) : jsonResponse(503, { detail: "Lỗi" }),
    });
    renderAt("/jobs");

    expect(await screen.findByRole("link", { name: /Backend Developer/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Công ty đang tuyển nhiều" })).toBeNull();
  });

  it("filters from the URL go to the API; currency only with salary_min", async () => {
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([]) });
    renderAt("/jobs?province_code=01&skills=python,sql&work_model=hybrid&employment_type=FullTime&salary_min=15000000&page=2");

    expect(await screen.findByText("Không tìm thấy việc làm phù hợp")).toBeInTheDocument();
    const query = lastJobsQuery(fetch);
    expect(Object.fromEntries(query)).toMatchObject({
      province_code: "01",
      skills: "python,sql",
      work_model: "hybrid",
      employment_type: "FullTime",
      salary_min: "15000000",
      currency: "VND",
      page: "2",
    });
  });

  it("skills and province apply only when pressing Tìm việc, back to page 1", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 30) });
    const router = renderAt("/jobs?page=2");
    await screen.findByTestId("job-count");

    await user.click(screen.getByRole("textbox", { name: "Tỉnh/thành" }));
    await user.click(await screen.findByRole("option", { name: "TP. Hồ Chí Minh", hidden: true }));
    expect(router.state.location.search).toBe("?page=2");

    await user.click(screen.getByRole("button", { name: "Tìm việc" }));
    await waitFor(() => expect(router.state.location.search).toBe("?province_code=79"));
    await waitFor(() => expect(lastJobsQuery(fetch).get("province_code")).toBe("79"));
    expect(lastJobsQuery(fetch).get("page")).toBe("1");
  });

  it("search box shows the filters from the URL", async () => {
    mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    renderAt("/jobs?province_code=79&skills=python");
    await screen.findByTestId("job-count");

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Tỉnh/thành" })).toHaveValue("TP. Hồ Chí Minh"));
    const skills = screen.getByRole("textbox", { name: "Kỹ năng" }).closest(".mantine-MultiSelect-root");
    expect(within(skills).getByText("Python")).toBeInTheDocument();
  });

  it("Tìm việc without changes does not refetch", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs?province_code=79");
    await screen.findByTestId("job-count");
    const before = listCalls(fetch).length;

    await user.click(screen.getByRole("button", { name: "Tìm việc" }));
    expect(router.state.location.search).toBe("?province_code=79");
    expect(listCalls(fetch)).toHaveLength(before);
  });

  it("work model pill filters immediately and shows the chosen value; clear removes all", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs?province_code=79");
    await screen.findByTestId("job-count");

    await user.click(screen.getByRole("button", { name: /Hình thức/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Từ xa" }));
    await waitFor(() => expect(router.state.location.search).toBe("?province_code=79&work_model=remote"));
    await waitFor(() => expect(lastJobsQuery(fetch).get("work_model")).toBe("remote"));
    expect(screen.getByRole("button", { name: /Từ xa/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Xóa lọc" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("a filter pill also applies the unapplied search-box draft", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs");
    await screen.findByTestId("job-count");

    await user.click(screen.getByRole("textbox", { name: "Tỉnh/thành" }));
    await user.click(await screen.findByRole("option", { name: "TP. Hồ Chí Minh", hidden: true }));
    await user.click(screen.getByRole("button", { name: /Hình thức/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Từ xa" }));

    await waitFor(() => expect(router.state.location.search).toBe("?province_code=79&work_model=remote"));
    await waitFor(() => expect(lastJobsQuery(fetch).get("province_code")).toBe("79"));
    expect(screen.getByRole("textbox", { name: "Tỉnh/thành" })).toHaveValue("TP. Hồ Chí Minh");
  });

  it("Xóa lọc also clears an unapplied search-box draft", async () => {
    const user = userEvent.setup();
    mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs?work_model=remote");
    await screen.findByTestId("job-count");

    await user.click(screen.getByRole("textbox", { name: "Tỉnh/thành" }));
    await user.click(await screen.findByRole("option", { name: "TP. Hồ Chí Minh", hidden: true }));
    expect(router.state.location.search).toBe("?work_model=remote");
    expect(screen.getByRole("textbox", { name: "Tỉnh/thành" })).toHaveValue("TP. Hồ Chí Minh");

    await user.click(screen.getByRole("button", { name: "Xóa lọc" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Tỉnh/thành" })).toHaveValue(""));
  });

  it("currency without salary_min does not count as a filter", async () => {
    mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    renderAt("/jobs?currency=USD");
    await screen.findByTestId("job-count");

    expect(screen.queryByRole("button", { name: "Xóa lọc" })).not.toBeInTheDocument();
  });

  it("work model pill still works when the catalog fails", async () => {
    const user = userEvent.setup();
    mockApi({ "GET /api/jobs": page([JOB], 1) });
    renderAt("/jobs?work_model=remote");
    await screen.findByTestId("job-count");

    expect(screen.getByRole("button", { name: /Từ xa/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Hình thức/ }));
    expect(await screen.findByRole("menuitem", { name: "Kết hợp" })).toBeInTheDocument();
  });

  it("salary filter applies on Enter and shows on the pill", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs");
    await screen.findByTestId("job-count");
    const before = listCalls(fetch).length;

    await user.click(screen.getByRole("button", { name: /Lương từ/ }));
    const input = await screen.findByRole("textbox", { name: "Lương tối thiểu" });
    await user.type(input, "20000000");
    expect(listCalls(fetch)).toHaveLength(before);
    await user.keyboard("{Enter}");

    await waitFor(() => expect(router.state.location.search).toBe("?salary_min=20000000"));
    await waitFor(() => expect(lastJobsQuery(fetch).get("currency")).toBe("VND"));
    expect(screen.getByRole("button", { name: /Từ 20 triệu/ })).toBeInTheDocument();
  });

  it("keyword and sorting go to the API; the keyword applies on Tìm việc", async () => {
    const user = userEvent.setup();
    const fetch = mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    const router = renderAt("/jobs");
    await screen.findByTestId("job-count");

    await user.type(screen.getByRole("textbox", { name: "Từ khóa" }), "  python dev ");
    expect(router.state.location.search).toBe("");
    await user.click(screen.getByRole("button", { name: "Tìm việc" }));
    await waitFor(() => expect(lastJobsQuery(fetch).get("q")).toBe("python dev"));
    expect(router.state.location.search).toBe("?q=python+dev");

    await user.click(screen.getByRole("textbox", { name: "Sắp xếp" }));
    await user.click(await screen.findByRole("option", { name: "Lương cao nhất", hidden: true }));
    await waitFor(() => expect(lastJobsQuery(fetch).get("ordering")).toBe("salary_desc"));
    expect(lastJobsQuery(fetch).get("q")).toBe("python dev");
  });

  it("relevance sorting is offered only with a keyword", async () => {
    const user = userEvent.setup();
    mockApi({ ...CATALOG, "GET /api/jobs": page([JOB], 1) });
    renderAt("/jobs");
    await screen.findByTestId("job-count");
    await user.click(screen.getByRole("textbox", { name: "Sắp xếp" }));
    expect(screen.queryByRole("option", { name: "Liên quan nhất", hidden: true })).toBeNull();
  });

  it("shows the total number of open jobs in the search box", async () => {
    mockApi({
      ...CATALOG,
      "GET /api/jobs": ({ query }) => (query.get("page_size") === String(PAGE_SIZE) ? page([JOB], 1) : page([JOB], 15)),
    });
    renderAt("/jobs?province_code=79");
    expect(await screen.findByText("15 việc làm đang tuyển")).toBeInTheDocument();
  });

  it("list still works when the catalog fails", async () => {
    mockApi({
      "GET /api/jobs/provinces": jsonResponse(503, { detail: "Lỗi" }),
      "GET /api/jobs/skills": [],
      "GET /api/jobs/work-models": [],
      "GET /api/jobs/currencies": [],
      "GET /api/jobs": page([JOB], 1),
    });
    renderAt("/jobs");
    expect(await screen.findByTestId("job-count")).toHaveTextContent("1 việc làm phù hợp");
    expect(await screen.findByText(/Không tải được danh mục/)).toBeInTheDocument();
  });

  it("an old link past the last page goes back to page 1", async () => {
    mockApi({
      ...CATALOG,
      "GET /api/jobs": ({ query }) => (query.get("page") === "5" ? jsonResponse(404, { detail: "Trang không hợp lệ." }) : page([JOB], 1)),
    });
    const router = renderAt("/jobs?page=5");
    expect(await screen.findByTestId("job-count")).toHaveTextContent("1 việc làm phù hợp");
    expect(router.state.location.search).toBe("");
  });
});

describe("Chi tiết tin", () => {
  it("shows the summary, content, company card and the apply button for a guest", async () => {
    const fetch = mockApi({
      [`GET /api/jobs/${JOB.id}`]: { ...JOB, deadline: "2099-01-01" },
      [`GET /api/users/${EMPLOYER}/company-profile`]: COMPANY,
      "GET /api/jobs": ({ query }) => (query.get("employer_id") === EMPLOYER ? page([JOB], 3) : page([])),
    });
    renderAt(`/jobs/${JOB.id}`);

    expect(await screen.findByRole("heading", { name: "Backend Developer" })).toBeInTheDocument();
    expect(screen.getByText(/Làm API\s+Viết test/)).toBeInTheDocument();
    expect(screen.getByText("Mức lương")).toBeInTheDocument();
    expect(screen.getByText("15.000.000 – 25.000.000 VND")).toBeInTheDocument();
    expect(screen.getByText("Địa điểm")).toBeInTheDocument();
    expect(screen.getByText(/^Còn \d+ ngày$/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mô tả công việc" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yêu cầu" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Python" })).toHaveAttribute("href", "/jobs?skills=python");
    expect(screen.getByRole("link", { name: "Xem công ty" })).toHaveAttribute("href", `/companies/${EMPLOYER}`);
    expect(await screen.findByText("3 tin đang tuyển")).toBeInTheDocument();
    expect(screen.getByText("Kết hợp")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đăng nhập để nộp hồ sơ" })).toBeInTheDocument();
    const countCall = callsTo(fetch, "GET", "/api/jobs").at(-1);
    expect(new URL(countCall.url, "http://localhost").searchParams.get("page_size")).toBe("1");
  });

  it("company job count hides when its request fails", async () => {
    mockApi({
      [`GET /api/jobs/${JOB.id}`]: JOB,
      [`GET /api/users/${EMPLOYER}/company-profile`]: COMPANY,
      "GET /api/jobs": jsonResponse(503, { detail: "Lỗi" }),
    });
    renderAt(`/jobs/${JOB.id}`);

    expect(await screen.findByRole("button", { name: "Đăng nhập để nộp hồ sơ" })).toBeInTheDocument();
    expect(screen.getByText("Không giới hạn")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("link", { name: "Xem công ty" })).toBeInTheDocument());
    expect(screen.queryByText(/tin đang tuyển/)).toBeNull();
  });

  it("closed job: notice and disabled apply button for a candidate", async () => {
    mockApi({
      [`GET /api/jobs/${JOB.id}`]: { ...JOB, status: "Closed" },
      [`GET /api/users/${EMPLOYER}/company-profile`]: jsonResponse(503, { detail: "Lỗi" }),
      "GET /api/applications/mine": page([]),
    });
    renderAt(`/jobs/${JOB.id}`, "candidate");

    expect(await screen.findByText("Tin đã đóng, không nhận hồ sơ mới.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Nộp hồ sơ" })).toBeDisabled());
    // Hồ sơ công ty lỗi: vẫn hiện tên công ty sao chép trong tin.
    expect(screen.getByRole("link", { name: "Xem công ty" })).toHaveAttribute("href", `/companies/${EMPLOYER}`);
  });

  it("expired job shows a notice", async () => {
    mockApi({
      [`GET /api/jobs/${JOB.id}`]: { ...JOB, deadline: "2020-01-01" },
      [`GET /api/users/${EMPLOYER}/company-profile`]: COMPANY,
    });
    renderAt(`/jobs/${JOB.id}`);
    expect(await screen.findByText("Tin đã hết hạn nộp hồ sơ.")).toBeInTheDocument();
  });

  it("unknown job shows not found", async () => {
    mockApi({});
    renderAt(`/jobs/${JOB.id}`);
    expect(await screen.findByRole("heading", { name: "Không tìm thấy tin tuyển dụng" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /nộp hồ sơ/i })).toBeNull();
  });
});

describe("Hồ sơ công ty", () => {
  it("shows the public profile and the company's open jobs", async () => {
    const fetch = mockApi({
      [`GET /api/users/${EMPLOYER}/company-profile`]: { ...COMPANY, website: "javascript:alert(1)" },
      "GET /api/jobs": page([JOB], 1),
    });
    renderAt(`/companies/${EMPLOYER}`);

    expect(await screen.findByRole("heading", { name: "Công ty ABC" })).toBeInTheDocument();
    expect(screen.getByText("Công ty phần mềm")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /javascript/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Giới thiệu công ty" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Việc làm đang tuyển (1)" })).toBeInTheDocument();
    expect(screen.getByText("1 việc làm đang tuyển")).toBeInTheDocument();
    const card = screen.getByRole("link", { name: /Backend Developer/ });
    expect(within(card).getByText("Hà Nội")).toBeInTheDocument();
    expect(lastJobsQuery(fetch).get("employer_id")).toBe(EMPLOYER);
  });

  it("company without open jobs shows an empty state", async () => {
    mockApi({ [`GET /api/users/${EMPLOYER}/company-profile`]: { ...COMPANY, description: null }, "GET /api/jobs": page([]) });
    renderAt(`/companies/${EMPLOYER}`);
    expect(await screen.findByText("Chưa có tin đang tuyển")).toBeInTheDocument();
    expect(screen.getByText("Công ty chưa có phần giới thiệu.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "https://abc.vn" })).toHaveAttribute("target", "_blank");
  });

  it("unknown company shows not found", async () => {
    mockApi({ "GET /api/jobs": page([]) });
    renderAt(`/companies/${EMPLOYER}`);
    expect(await screen.findByRole("heading", { name: "Không tìm thấy công ty" })).toBeInTheDocument();
  });
});

describe("helpers", () => {
  it("timeAgo, isNewJob and daysUntilDeadline for job cards", () => {
    const now = new Date("2026-12-09T05:00:00Z");
    expect(timeAgo("2026-12-09T04:40:00Z", now)).toBe("20 phút trước");
    expect(timeAgo("2026-12-09T02:00:00Z", now)).toBe("3 giờ trước");
    expect(timeAgo("2026-12-04T05:00:00Z", now)).toBe("5 ngày trước");
    expect(timeAgo("2026-10-01T05:00:00Z", now)).toBe("01/10/2026");
    expect(timeAgo("rác", now)).toBe("");
    expect(isNewJob("2026-12-07T05:00:00Z", now)).toBe(true);
    expect(isNewJob("2026-12-05T05:00:00Z", now)).toBe(false);
    expect(daysUntilDeadline("2026-12-12", now)).toBe(3);
    expect(daysUntilDeadline("2026-12-09", now)).toBe(0);
    expect(daysUntilDeadline(null, now)).toBeNull();
  });


  it("open job accepts applications until the end of its deadline in Vietnam time", () => {
    // 2026-12-08 17:30 UTC = 2026-12-09 00:30 giờ Việt Nam.
    const now = new Date("2026-12-08T17:30:00Z");
    expect(todayInVietnam(now)).toBe("2026-12-09");
    expect(isAcceptingApplications({ status: "Open", deadline: "2026-12-09" }, now)).toBe(true);
    expect(isAcceptingApplications({ status: "Open", deadline: "2026-12-08" }, now)).toBe(false);
    expect(isAcceptingApplications({ status: "Open", deadline: null }, now)).toBe(true);
    expect(isAcceptingApplications({ status: "Closed", deadline: null }, now)).toBe(false);
  });

  it("safeHttpUrl keeps only http(s) links", () => {
    expect(safeHttpUrl("https://abc.vn")).toBe("https://abc.vn");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});
