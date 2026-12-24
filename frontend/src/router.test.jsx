import { MantineProvider } from "@mantine/core";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { apiGet } from "./api/client.js";
import { AuthProvider } from "./auth/AuthProvider.jsx";
import { formatSalary, JobCard } from "./components/JobCard.jsx";
import { StatusBadge } from "./components/StatusBadge.jsx";
import { routes } from "./router.jsx";
import "./test/preloadPages.js";
import { theme } from "./theme.js";

function signInAs(role) {
  sessionStorage.setItem(
    "rcp.mockUser",
    JSON.stringify({ sub: `mock-${role}`, email: `${role}@example.com`, "cognito:groups": [role] }),
  );
}

function renderAt(path, role) {
  if (role) signInAs(role);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <MantineProvider theme={theme}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
}

const PAGES = [
  ["/", null, "Bạn muốn làm việc gì?"],
  ["/jobs", null, "Tìm công việc phù hợp với bạn"],
  ["/about", null, "Về JobStream"],
  ["/policy", null, "Chính sách sử dụng"],
  ["/privacy", null, "Chính sách bảo mật"],
  ["/jobs/123", null, "Chi tiết tin tuyển dụng"],
  ["/companies/abc", null, "Hồ sơ công ty"],
  ["/login", null, "Đăng nhập"],
  ["/register", null, "Đăng ký"],
  ["/status", null, "Trạng thái hệ thống"],
  ["/notifications", "candidate", "Thông báo"],
  ["/candidate/profile", "candidate", "Hồ sơ của tôi"],
  ["/candidate/applications", "candidate", "Việc đã nộp"],
  ["/candidate/recommendations", "candidate", "Tìm công việc phù hợp với bạn"],
  ["/employer/company", "employer", "Hồ sơ công ty của tôi"],
  ["/employer/jobs", "employer", "Tin tuyển dụng"],
  ["/employer/jobs/new", "employer", "Đăng tin mới"],
  ["/employer/jobs/123/edit", "employer", "Sửa tin tuyển dụng"],
  ["/employer/applications", "employer", "Hồ sơ nhận được"],
  ["/employer/applications/123", "employer", "Chi tiết hồ sơ"],
];

describe("routing", () => {
  it("shows the admin menu and opens the admin area after login", async () => {
    renderAt("/login");
    await userEvent.click(await screen.findByRole("button", { name: "Vào thử: Quản trị viên" }));
    expect(await screen.findByRole("heading", { name: "Tổng quan" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tài khoản" }));
    expect(await screen.findByRole("menuitem", { name: "Quản trị", hidden: true })).toHaveAttribute("href", "/admin");
    expect(screen.queryByText("Đổi ảnh đại diện")).not.toBeInTheDocument();
    expect(screen.queryByTestId("avatar-input")).not.toBeInTheDocument();
  });

  it("uses the admin shell only inside /admin", async () => {
    renderAt("/admin/accounts", "admin");
    const nav = within(await screen.findByRole("navigation", { name: "Quản trị" }));
    expect(nav.getByRole("link", { name: "Tài khoản" })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("link", { name: "Tổng quan" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Xem trang tuyển dụng" }));
    expect(await screen.findByRole("contentinfo")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Quản trị" })).not.toBeInTheDocument();
  });

  it("denies conflicting roles like user-service", async () => {
    sessionStorage.setItem("rcp.mockUser", JSON.stringify({ name: "An", "cognito:groups": ["candidate", "admin"] }));
    renderAt("/admin");
    expect(await screen.findByText("403")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Quản trị", hidden: true })).not.toBeInTheDocument();
  });

  it.each(["candidate", "employer"])("hides the admin menu and shows 403 for %s", async (role) => {
    renderAt("/admin", role);
    expect(await screen.findByText("403")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Quản trị", hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tổng quan" })).not.toBeInTheDocument();
  });

  it("requires login for guests visiting /admin", async () => {
    renderAt("/admin");
    expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("home is public", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Bạn muốn làm việc gì?" })).toBeInTheDocument();
  });

  it.each(PAGES)("%s renders its title", async (path, role, title) => {
    renderAt(path, role);
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
  });

  it("guest is sent to login and back", async () => {
    renderAt("/employer/applications");
    const button = await screen.findByRole("button", { name: "Vào thử: Nhà tuyển dụng" });
    await userEvent.click(button);
    expect(await screen.findByRole("heading", { name: "Hồ sơ nhận được" })).toBeInTheDocument();
  });

  it("login without a target goes to the role's home", async () => {
    renderAt("/login");
    await userEvent.click(await screen.findByRole("button", { name: "Vào thử: Ứng viên" }));
    expect(await screen.findByRole("heading", { name: "Hồ sơ của tôi" })).toBeInTheDocument();
  });

  it("returns to the exact page with its query", async () => {
    const router = createMemoryRouter(routes, { initialEntries: ["/candidate/applications?status=Pending"] });
    render(
      <MantineProvider theme={theme}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MantineProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Vào thử: Ứng viên" }));
    await screen.findByRole("heading", { name: "Việc đã nộp" });
    expect(router.state.location.search).toBe("?status=Pending");
  });

  it("login as another role than the target goes to the role's home", async () => {
    renderAt("/employer/jobs");
    await userEvent.click(await screen.findByRole("button", { name: "Vào thử: Ứng viên" }));
    expect(await screen.findByRole("heading", { name: "Hồ sơ của tôi" })).toBeInTheDocument();
  });

  it("signed-in user opening /login goes to the role's home", async () => {
    renderAt("/login", "employer");
    expect(await screen.findByRole("heading", { name: "Tin tuyển dụng" })).toBeInTheDocument();
  });

  it("guest cannot open notifications", async () => {
    renderAt("/notifications");
    expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("401 on a public page sends user to login and back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"Hết phiên."}', { status: 401 })),
    );
    renderAt("/jobs/123", "candidate");
    await screen.findByRole("heading", { name: "Chi tiết tin tuyển dụng" });
    await act(async () => {
      await apiGet("/api/applications").catch(() => {});
    });
    vi.unstubAllGlobals();
    await userEvent.click(await screen.findByRole("button", { name: "Vào thử: Ứng viên" }));
    expect(await screen.findByRole("heading", { name: "Chi tiết tin tuyển dụng" })).toBeInTheDocument();
  });

  it("401 for a guest on a public page stays on the page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('{"detail":"Chưa đăng nhập."}', { status: 401 })),
    );
    renderAt("/jobs/123");
    await screen.findByRole("heading", { name: "Chi tiết tin tuyển dụng" });
    await act(async () => {
      await apiGet("/api/applications").catch(() => {});
    });
    vi.unstubAllGlobals();
    expect(screen.getByRole("heading", { name: "Chi tiết tin tuyển dụng" })).toBeInTheDocument();
  });

  it("wrong role sees forbidden", async () => {
    renderAt("/employer/jobs", "candidate");
    expect(await screen.findByText("Bạn không có quyền xem trang này.")).toBeInTheDocument();
  });

  it("menu follows role", async () => {
    renderAt("/", "employer");
    expect((await screen.findAllByRole("link", { name: "Hồ sơ nhận được", hidden: true })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Gợi ý cho tôi" })).toBeNull();
  });

  it("highlights the current menu item", async () => {
    renderAt("/employer/jobs/new", "employer");
    // Menu ngang chỉ hiện từ 1200px, jsdom rộng 1024px: tính cả phần tử bị CSS ẩn.
    const current = await screen.findByRole("link", { name: "Tin tuyển dụng", hidden: true });
    expect(current).toHaveAttribute("data-variant", "light");
    expect(current).toHaveAttribute("aria-current", "page");
    const jobs = screen.getByRole("link", { name: "Việc làm", hidden: true });
    expect(jobs).toHaveAttribute("data-variant", "subtle");
    expect(jobs).not.toHaveAttribute("aria-current");
  });

  it("unknown path shows 404", async () => {
    renderAt("/khong-ton-tai");
    expect(await screen.findByRole("heading", { name: "Không tìm thấy trang" })).toBeInTheDocument();
  });
});

describe("JobCard", () => {
  const job = {
    id: "5f0c6a52-0000-4000-8000-000000000001",
    employer_id: "e1",
    title: "Backend Developer",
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
    skills: [],
    created_at: "2026-12-01T00:00:00Z",
  };

  it("shows summary and links to detail", () => {
    const router = createMemoryRouter([{ path: "/", element: <JobCard job={job} /> }]);
    render(
      <MantineProvider theme={theme}>
        <RouterProvider router={router} />
      </MantineProvider>,
    );
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", `/jobs/${job.id}`);
    expect(screen.getByText("Backend Developer")).toBeInTheDocument();
    expect(screen.getByText("Hà Nội")).toBeInTheDocument();
    expect(screen.getByText("15 – 25 triệu")).toBeInTheDocument();
    // Hình thức làm việc chỉ hiện ở trang chi tiết (thiết kế Peacock).
    expect(screen.queryByText("Kết hợp")).toBeNull();
  });

  it("formats salary range", () => {
    expect(formatSalary(job)).toBe("15.000.000 – 25.000.000 VND");
    expect(formatSalary({ salary_min: null, salary_max: null, currency: null })).toBe("Thỏa thuận");
  });
});

describe("StatusBadge", () => {
  function renderBadge(status) {
    return render(
      <MantineProvider theme={theme}>
        <StatusBadge status={status} />
      </MantineProvider>,
    );
  }

  it("maps known statuses", () => {
    renderBadge("Approved");
    expect(screen.getByText("Đã duyệt")).toBeInTheDocument();
  });

  it("maps job statuses", () => {
    renderBadge("Open");
    expect(screen.getByText("Đang tuyển")).toBeInTheDocument();
  });

  it("shows unknown status as is", () => {
    renderBadge("WEIRD");
    expect(screen.getByText("WEIRD")).toBeInTheDocument();
  });
});
