import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../auth/AuthProvider.jsx";
import { routes } from "../router.jsx";
import "../test/preloadPages.js";
import { mockApi } from "../test/fetchMock.js";
import { theme } from "../theme.js";
import { jobsUrl, LATEST_COUNT, rankSkills, shortProvinceName } from "./HomePage.jsx";

const PROVINCES = [
  { code: "01", name: "Hà Nội" },
  { code: "79", name: "Thành phố Hồ Chí Minh" },
];
const skill = (name) => ({ id: name.length, name, slug: name.toLowerCase().replace(/\s+/g, "-") });
const job = (n, skills = [skill("Python")]) => ({
  id: `5f0c6a52-0000-4000-8000-${String(n).padStart(12, "0")}`,
  employer_id: MOCK_SUBS.employer,
  title: `Việc số ${n}`,
  salary_min: null,
  salary_max: null,
  currency: "VND",
  status: "Open",
  province: PROVINCES[0],
  deadline: null,
  company_name: "Công ty ABC",
  company_logo_key: null,
  skills,
  created_at: "2026-12-01T00:00:00Z",
});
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
    <MantineProvider theme={theme} env="test">
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("rankSkills, jobsUrl", () => {
  it("ranks skills by how many jobs use them, ties keep first appearance", () => {
    const jobs = [job(1, [skill("SQL"), skill("Kế toán")]), job(2, [skill("Kế toán")]), job(3, [skill("React")])];
    expect(rankSkills(jobs, 2).map((s) => s.name)).toEqual(["Kế toán", "SQL"]);
    expect(rankSkills([])).toEqual([]);
  });

  it("short province names drop the administrative prefix", () => {
    expect(shortProvinceName("Thành phố Hồ Chí Minh")).toBe("Hồ Chí Minh");
    expect(shortProvinceName("Tỉnh Lào Cai")).toBe("Lào Cai");
    expect(shortProvinceName("Huế")).toBe("Huế");
  });

  it("drops empty filters", () => {
    expect(jobsUrl({ q: "", province_code: "" })).toBe("/jobs");
    expect(jobsUrl({ q: "kế toán", province_code: "79" })).toBe("/jobs?q=k%E1%BA%BF+to%C3%A1n&province_code=79");
  });
});

describe("Trang chủ", () => {
  it("the search sentence opens the job list with keyword and province", async () => {
    mockApi({ "GET /api/jobs": page([job(1)], 1), "GET /api/jobs/provinces": PROVINCES });
    const router = renderAt("/");

    await userEvent.type(screen.getByRole("textbox", { name: "Từ khóa" }), "  kế toán  ");
    const province = screen.getByRole("textbox", { name: "Tỉnh/thành" });
    await waitFor(() => expect(province).toBeEnabled());
    await userEvent.click(province);
    await userEvent.click(await screen.findByRole("option", { name: "Hồ Chí Minh" }));
    await userEvent.click(screen.getByRole("button", { name: "Tìm việc" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/jobs"));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("q")).toBe("kế toán");
    expect(params.get("province_code")).toBe("79");
  });

  it("shows the job count, popular skills and the newest jobs", async () => {
    const jobs = Array.from({ length: 8 }, (_, i) => job(i + 1, i < 3 ? [skill("Kế toán")] : [skill("Python")]));
    mockApi({ "GET /api/jobs": page(jobs, 120), "GET /api/jobs/provinces": PROVINCES });
    renderAt("/");

    expect(await screen.findByText(/120 việc làm đang tuyển/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Python" })).toHaveAttribute("href", "/jobs?skills=python");
    expect(screen.getByRole("link", { name: "Kế toán" })).toHaveAttribute("href", "/jobs?skills=k%E1%BA%BF-to%C3%A1n");

    const latest = screen.getByRole("region", { name: "Việc mới đăng" });
    expect(within(latest).getAllByRole("link", { name: /Việc số/ })).toHaveLength(LATEST_COUNT);
    expect(within(latest).getByRole("link", { name: "Xem tất cả việc làm" })).toHaveAttribute("href", "/jobs");
  });

  it("hides the newest-jobs section when the request fails, the search still works", async () => {
    mockApi({ "GET /api/jobs/provinces": PROVINCES });
    renderAt("/");

    expect(await screen.findByRole("button", { name: "Tìm việc" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("region", { name: "Việc mới đăng" })).toBeNull());
  });

  it("guests are invited to register; a candidate gets a link to the profile", async () => {
    mockApi({ "GET /api/jobs": page([]), "GET /api/jobs/provinces": PROVINCES });
    renderAt("/");
    expect(await screen.findByRole("link", { name: "Đăng ký tài khoản ứng viên" })).toHaveAttribute("href", "/register");
    expect(screen.getByRole("link", { name: "Đăng ký tài khoản nhà tuyển dụng" })).toHaveAttribute("href", "/register");
  });

  it("a logged-in candidate sees only the candidate action", async () => {
    mockApi({
      "GET /api/jobs": page([]),
      "GET /api/jobs/provinces": PROVINCES,
      "GET /api/notifications/unread-count": { count: 0 },
    });
    renderAt("/", "candidate");
    expect(await screen.findByRole("link", { name: "Mở hồ sơ của tôi" })).toHaveAttribute("href", "/candidate/profile");
    expect(screen.queryByRole("link", { name: "Đăng tin mới" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Đăng ký tài khoản/ })).toBeNull();
  });
});

describe("Về chúng tôi", () => {
  it("summarises the project in a few short sections and introduces the team", async () => {
    mockApi({});
    renderAt("/about");

    const statements = await screen.findByRole("region", { name: "Định vị" });
    expect(within(statements).getByText("Tìm đúng việc, tuyển đúng người.")).toBeInTheDocument();
    const pillars = screen.getByRole("region", { name: "Dành cho ai" });
    expect(within(pillars).getAllByRole("heading", { level: 2 })).toHaveLength(3);
    const team = screen.getByRole("region", { name: "Đội ngũ" });
    for (const name of ["Thanh Thủy", "Nhật Lưu", "Minh Thông", "Hoàng Quân"]) {
      expect(within(team).getByText(name)).toBeInTheDocument();
    }
    expect(screen.getByRole("region", { name: "Bắt đầu" })).toBeInTheDocument();
  });

  it("shows the three steps for candidates without animation when the browser cannot observe scrolling", async () => {
    mockApi({});
    renderAt("/about");
    const steps = await screen.findByRole("region", { name: "Cách hoạt động" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
    expect(within(steps).getByText("Nộp hồ sơ kèm CV và thư giới thiệu")).toBeInTheDocument();
    // Đường dẫn trong banner và nút "Trang chủ" trên menu.
    for (const link of screen.getAllByRole("link", { name: "Trang chủ" })) expect(link).toHaveAttribute("href", "/");
  });

  it("is linked from the menu", async () => {
    mockApi({ "GET /api/jobs": page([]), "GET /api/jobs/provinces": PROVINCES });
    renderAt("/");
    // Menu trên và footer.
    const links = await screen.findAllByRole("link", { name: "Về chúng tôi", hidden: true });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute("href", "/about");
  });
});
