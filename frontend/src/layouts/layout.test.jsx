import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lazy } from "react";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.jsx";
import { AppLayout } from "./AppLayout.jsx";
import { RouteErrorPage } from "../pages/RouteErrorPage.jsx";
import { lazyPage, ROUTER_PROVIDER_PROPS, routes } from "../router.jsx";
import "../test/preloadPages.js";
import { callsTo, mockApi } from "../test/fetchMock.js";
import { theme } from "../theme.js";

const S3_URL = "https://media.s3.example.com/";

function renderAt(path, role) {
  if (role) {
    sessionStorage.setItem(
      "rcp.mockUser",
      JSON.stringify({ sub: `mock-${role}`, email: `${role}@example.com`, "cognito:groups": [role] }),
    );
  } else {
    sessionStorage.removeItem("rcp.mockUser");
  }
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider theme={theme}>
      <Notifications />
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </MantineProvider>,
  );
  return router;
}

function navLabels() {
  const header = screen.getAllByRole("banner")[0]; // header của AppShell đứng đầu trang
  return within(header)
    // Menu ngang chỉ hiện từ 1200px, jsdom rộng 1024px: tính cả phần tử bị CSS ẩn.
    .getAllByRole("link", { hidden: true })
    .map((link) => link.textContent)
    .filter((text) => text && !text.includes("JobStream"));
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  // Store thông báo của Mantine dùng chung giữa các test: quá 5 cái thì thông báo mới phải xếp hàng.
  notifications.clean();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Lazy-loaded pages", () => {
  it("keeps the header and shows a loader while a page chunk loads", async () => {
    mockApi({});
    const NeverLoads = lazy(() => new Promise(() => {}));
    const router = createMemoryRouter([{ element: <AppLayout />, children: [{ path: "/", element: <NeverLoads /> }] }]);
    render(
      <MantineProvider theme={theme}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MantineProvider>,
    );

    expect(await screen.findByLabelText("Đang tải trang")).toBeInTheDocument();
    expect(screen.getAllByRole("banner")[0]).toHaveTextContent("JobStream");
  });

  it("shows the loader right away when following a link to a page that has not loaded yet", async () => {
    mockApi({});
    const NeverLoads = lazy(() => new Promise(() => {}));
    const router = createMemoryRouter([
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <Link to="/next">Sang trang mới</Link> },
          { path: "/next", element: <NeverLoads /> },
        ],
      },
    ]);
    render(
      <MantineProvider theme={theme}>
        <AuthProvider>
          <RouterProvider router={router} {...ROUTER_PROVIDER_PROPS} />
        </AuthProvider>
      </MantineProvider>,
    );

    // Mặc định React Router chuyển trang trong startTransition: React giữ trang cũ tới khi chunk tải xong,
    // người dùng bấm link mà không thấy gì xảy ra.
    await userEvent.click(await screen.findByRole("link", { name: "Sang trang mới" }));
    expect(await screen.findByLabelText("Đang tải trang")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sang trang mới" })).not.toBeInTheDocument();
  });

  // Dùng route gốc và route bắt lỗi thật của router.jsx, chỉ thay các trang bằng một trang thử.
  function renderRoutesWithPage(Page) {
    const [root] = routes;
    const [pages] = root.children;
    const router = createMemoryRouter([{ ...root, children: [{ ...pages, children: [{ path: "/", element: <Page /> }] }] }]);
    render(
      <MantineProvider theme={theme}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MantineProvider>,
    );
  }

  it("keeps the loader instead of the error page while chunkReload reloads the page", async () => {
    mockApi({});
    // chunkReload.js chặn vite:preloadError thì import() của Vite trả về undefined thay vì ném lỗi.
    const Reloading = lazyPage(() => Promise.resolve(undefined));
    renderRoutesWithPage(Reloading);

    expect(await screen.findByLabelText("Đang tải trang")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByLabelText("Đang tải trang")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Không mở được trang" })).not.toBeInTheDocument();
  });

  it("shows the error page inside the layout when a page chunk fails to load", async () => {
    mockApi({});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = lazyPage(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    renderRoutesWithPage(Broken);

    expect(await screen.findByRole("heading", { name: "Không mở được trang" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tải lại" })).toBeInTheDocument();
    expect(screen.getAllByRole("banner")[0]).toHaveTextContent("JobStream");
  });

  it("tries the chunk again the next time the page opens after a failed load", async () => {
    mockApi({});
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Lần đầu mất mạng, lần sau tải được.
    const load = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
      .mockResolvedValue({ default: () => <p>Trang đã tải</p> });
    const Flaky = lazyPage(load);
    const [root] = routes;
    const [pages] = root.children;
    const router = createMemoryRouter(
      [
        {
          ...root,
          children: [
            {
              ...pages,
              children: [
                { path: "/", element: <Link to="/flaky">Mở trang</Link> },
                { path: "/flaky", element: <Flaky /> },
              ],
            },
          ],
        },
      ],
      { initialEntries: ["/flaky"] },
    );
    render(
      <MantineProvider theme={theme}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MantineProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Không mở được trang" })).toBeInTheDocument();

    await act(() => router.navigate("/"));
    await userEvent.click(await screen.findByRole("link", { name: "Mở trang" }));

    expect(await screen.findByText("Trang đã tải")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("RouteErrorPage", () => {
  it("reloads the page from the Tải lại button", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    function Throws() {
      throw new Error("boom");
    }
    const router = createMemoryRouter([
      { path: "/", element: <Throws />, errorElement: <RouteErrorPage reload={reload} /> },
    ]);
    render(
      <MantineProvider theme={theme}>
        <RouterProvider router={router} />
      </MantineProvider>,
    );

    await userEvent.click(await screen.findByRole("button", { name: "Tải lại" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("Header", () => {
  it("employer menu: Trang chủ, Việc làm, role pages, then Về chúng tôi last", async () => {
    mockApi({});
    renderAt("/about", "employer");
    await screen.findByRole("heading", { name: "Về JobStream" });

    expect(navLabels()).toEqual([
      "Trang chủ",
      "Việc làm",
      "Công ty",
      "Tin tuyển dụng",
      "Hồ sơ nhận được",
      "Về chúng tôi",
    ]);
  });

  it("candidate menu no longer has the recommendations page", async () => {
    mockApi({});
    renderAt("/about", "candidate");
    await screen.findByRole("heading", { name: "Về JobStream" });

    expect(navLabels()).toEqual(["Trang chủ", "Việc làm", "Hồ sơ của tôi", "Việc đã nộp", "Về chúng tôi"]);
  });

  it("logo links home", async () => {
    mockApi({});
    renderAt("/about");
    expect(await screen.findByRole("link", { name: "JobStream" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "Tài khoản" })).toBeNull();
  });

  it("logo still links home when signed in; sign out lives in the avatar menu", async () => {
    mockApi({});
    renderAt("/about", "candidate");
    expect(await screen.findByRole("link", { name: "JobStream" })).toHaveAttribute("href", "/");

    await userEvent.click(screen.getByRole("button", { name: "Tài khoản" }));
    expect(await screen.findByRole("menuitem", { name: "Đăng xuất", hidden: true })).toBeInTheDocument();
  });

  it.each(["candidate", "employer", "admin"])("%s avatar menu links to change password", async (role) => {
    mockApi({});
    renderAt("/about", role);
    await userEvent.click(await screen.findByRole("button", { name: "Tài khoản" }));
    expect(await screen.findByRole("menuitem", { name: "Đổi mật khẩu", hidden: true })).toHaveAttribute(
      "href",
      "/account/password",
    );
  });

  it("employer avatar opens a menu with job posts and received applications", async () => {
    mockApi({});
    const router = renderAt("/about", "employer");

    await userEvent.click(await screen.findByRole("button", { name: "Tài khoản" }));
    // Mantine đang chạy hiệu ứng mở menu nên mục còn bị coi là ẩn.
    expect(await screen.findByRole("menuitem", { name: "Đổi ảnh đại diện", hidden: true })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Hồ sơ nhận được", hidden: true }));

    expect(router.state.location.pathname).toBe("/employer/applications");
  });

  it("candidate avatar menu links to recommended jobs", async () => {
    mockApi({});
    renderAt("/about", "candidate");

    await userEvent.click(await screen.findByRole("button", { name: "Tài khoản" }));
    expect(await screen.findByRole("menuitem", { name: "Gợi ý việc làm", hidden: true })).toHaveAttribute(
      "href",
      "/jobs?view=recommended",
    );
    expect(screen.getByRole("menuitem", { name: "Việc đã nộp", hidden: true })).toBeInTheDocument();
  });
});

describe("Đổi ảnh đại diện", () => {
  const PROFILE = {
    user_id: "mock-candidate",
    full_name: "Nguyễn Văn An",
    phone_number: "0901234567",
    experience_years: 2,
    bio: "Xin chào",
    avatar_key: null,
  };
  const KEY = "avatars/mock-candidate/00000000-0000-4000-8000-000000000001.png";

  it("uploads the image and keeps the other profile fields", async () => {
    const fetch = mockApi({
      "GET /api/users/me/candidate-profile": PROFILE,
      "POST /api/applications/uploads": { key: KEY, url: S3_URL, fields: { key: KEY }, public_url: null },
      [`POST ${S3_URL}`]: () => new Response(null, { status: 204 }),
      "PUT /api/users/me/candidate-profile": ({ body }) => ({ ...PROFILE, ...body }),
    });
    renderAt("/about", "candidate");
    await screen.findByRole("heading", { name: "Về JobStream" });

    const file = new File(["x"], "me.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("avatar-input"), { target: { files: [file] } });

    expect(await screen.findByText("Đã đổi ảnh đại diện.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/applications/uploads")[0].body).toEqual({ purpose: "avatar", content_type: "image/png" });
    expect(callsTo(fetch, "PUT", "/api/users/me/candidate-profile")[0].body).toEqual({
      full_name: "Nguyễn Văn An",
      phone_number: "0901234567",
      experience_years: 2,
      bio: "Xin chào",
      avatar_key: KEY,
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Tài khoản" }).querySelector("img")).toHaveAttribute("src", "blob:avatar"),
    );
  });

  it("employer changes the company logo", async () => {
    const company = { user_id: "mock-employer", company_name: "ABC", description: null, website: "https://abc.vn", logo_key: null };
    const logoKey = "logos/mock-employer/00000000-0000-4000-8000-000000000002.webp";
    const fetch = mockApi({
      "GET /api/users/me/company-profile": company,
      "POST /api/applications/uploads": { key: logoKey, url: S3_URL, fields: { key: logoKey }, public_url: null },
      [`POST ${S3_URL}`]: () => new Response(null, { status: 204 }),
      "PUT /api/users/me/company-profile": ({ body }) => ({ ...company, ...body }),
    });
    renderAt("/about", "employer");
    await screen.findByRole("heading", { name: "Về JobStream" });

    fireEvent.change(screen.getByTestId("avatar-input"), {
      target: { files: [new File(["x"], "logo.webp", { type: "image/webp" })] },
    });

    expect(await screen.findByText("Đã đổi ảnh đại diện.")).toBeInTheDocument();
    expect(callsTo(fetch, "PUT", "/api/users/me/company-profile")[0].body).toEqual({
      company_name: "ABC",
      description: null,
      website: "https://abc.vn",
      logo_key: logoKey,
    });
  });

  // Form đang mở giữ key ảnh cũ: nếu không nhận key mới, bấm "Lưu" sau đó sẽ đặt lại ảnh cũ.
  it.each([
    {
      role: "candidate",
      path: "/candidate/profile",
      api: "/api/users/me/candidate-profile",
      profile: { ...PROFILE, avatar_key: "avatars/mock-candidate/old.png" },
      keyField: "avatar_key",
      newKey: KEY,
      field: "Họ và tên",
      typed: "Nguyễn Văn Bình",
      nameField: "full_name",
    },
    {
      role: "employer",
      path: "/employer/company",
      api: "/api/users/me/company-profile",
      profile: { user_id: "mock-employer", company_name: "ABC", description: null, website: null, logo_key: "logos/old.png" },
      keyField: "logo_key",
      newKey: "logos/mock-employer/new.png",
      field: "Tên công ty",
      typed: "ABC Mới",
      nameField: "company_name",
    },
  ])("$role: saving the profile form after changing the image keeps the new image", async (c) => {
    const fetch = mockApi({
      "GET /api/users/me": { id: `mock-${c.role}`, email: `${c.role}@example.com`, role: c.role, has_profile: true },
      [`GET ${c.api}`]: c.profile,
      "POST /api/applications/uploads": { key: c.newKey, url: S3_URL, fields: { key: c.newKey }, public_url: null },
      [`POST ${S3_URL}`]: () => new Response(null, { status: 204 }),
      [`PUT ${c.api}`]: ({ body }) => ({ ...c.profile, ...body }),
    });
    renderAt(c.path, c.role);
    const input = await screen.findByLabelText(c.field, { exact: false });

    // Ô đang sửa dở trước khi đổi ảnh phải được giữ nguyên.
    await userEvent.clear(input);
    await userEvent.type(input, c.typed);
    fireEvent.change(screen.getByTestId("avatar-input"), {
      target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
    });
    // Chờ lần PUT của menu avatar (thông báo "Đã đổi ảnh" của test trước có thể còn trên màn hình).
    await waitFor(() => expect(callsTo(fetch, "PUT", c.api)).toHaveLength(1));
    expect(callsTo(fetch, "PUT", c.api)[0].body[c.keyField]).toBe(c.newKey);
    // Header và form mỗi bên tạo một URL xem trước: form đã nhận sự kiện đổi ảnh.
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(2));
    expect(input).toHaveValue(c.typed);

    await userEvent.click(screen.getByRole("button", { name: "Lưu" }));

    await waitFor(() => expect(callsTo(fetch, "PUT", c.api)).toHaveLength(2));
    const formSave = callsTo(fetch, "PUT", c.api)[1].body;
    expect(formSave[c.keyField]).toBe(c.newKey);
    expect(formSave[c.nameField]).toBe(c.typed);
  });

  it("without a profile it sends the user to create one first", async () => {
    const fetch = mockApi({});
    const router = renderAt("/about", "candidate");
    await screen.findByRole("heading", { name: "Về JobStream" });

    fireEvent.change(screen.getByTestId("avatar-input"), {
      target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("Hãy lưu hồ sơ trước khi đặt ảnh đại diện.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/candidate/profile"));
    expect(callsTo(fetch, "POST", "/api/applications/uploads")).toHaveLength(0);
  });
});

describe("Footer", () => {
  it("shows contact info, links and social icons", async () => {
    mockApi({});
    renderAt("/about");
    const footer = await screen.findByRole("contentinfo");

    expect(within(footer).getByRole("link", { name: "n23dccn195@student.ptithcm.edu.vn" })).toHaveAttribute(
      "href",
      "mailto:n23dccn195@student.ptithcm.edu.vn",
    );
    expect(within(footer).getByRole("link", { name: "0362 420 105" })).toHaveAttribute("href", "tel:0362420105");
    expect(within(footer).getByText(/97 Man Thiện/)).toBeInTheDocument();
    expect(within(footer).getByRole("link", { name: "Về chúng tôi" })).toHaveAttribute("href", "/about");
    expect(within(footer).getByRole("link", { name: "Chính sách" })).toHaveAttribute("href", "/policy");
    expect(within(footer).getByRole("link", { name: "Bảo mật" })).toHaveAttribute("href", "/privacy");
    for (const text of ["Tin tức", "Cơ hội nghề nghiệp"]) {
      expect(within(footer).getByText(text)).toBeInTheDocument();
    }
    for (const name of ["YouTube", "Facebook", "Instagram"]) {
      expect(within(footer).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(footer).getByText(/JobStream\. All rights reserved/)).toBeInTheDocument();
  });
});

describe("Trang Chính sách và Bảo mật", () => {
  it("footer opens the privacy page with the real data rules", async () => {
    mockApi({});
    const router = renderAt("/about");
    const footer = await screen.findByRole("contentinfo");
    vi.spyOn(window, "scrollTo");

    await userEvent.click(within(footer).getByRole("link", { name: "Bảo mật" }));

    expect(router.state.location.pathname).toBe("/privacy");
    expect(await screen.findByRole("heading", { level: 1, name: "Chính sách bảo mật" })).toBeInTheDocument();
    // Mở trang mới thì cuộn lên đầu, không ở lại vị trí cuối trang cũ.
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 0));
    expect(screen.getByText(/link tải chỉ dùng được trong 5 phút/)).toBeInTheDocument();
    expect(screen.getByText("Số điện thoại không chia sẻ với nhà tuyển dụng.")).toBeInTheDocument();
    expect(screen.getByText(/Ảnh đại diện và logo công ty là ảnh công khai/)).toBeInTheDocument();
  });

  it("typing another address in the same tab opens the page at the top", async () => {
    // Trang tải mới nào cũng có khóa lịch sử "default"; vị trí cuộn của trang trước lưu theo khóa đó.
    sessionStorage.setItem("react-router-scroll-positions", JSON.stringify({ default: 1500 }));
    mockApi({});
    vi.spyOn(window, "scrollTo");

    renderAt("/privacy");

    expect(await screen.findByRole("heading", { level: 1, name: "Chính sách bảo mật" })).toBeInTheDocument();
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 0));
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 1500);
  });

  it("policy page lists numbered sections", async () => {
    mockApi({});
    renderAt("/policy");

    expect(await screen.findByRole("heading", { level: 1, name: "Chính sách sử dụng" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "1. Phạm vi" })).toBeInTheDocument();
    expect(screen.getByText("Không thu bất kỳ khoản phí nào của ứng viên.")).toBeInTheDocument();
  });
});
