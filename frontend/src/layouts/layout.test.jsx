import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider.jsx";
import { routes } from "../router.jsx";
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
    .filter((text) => text && !text.includes("Recruitment Cloud"));
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe("Header", () => {
  it("employer menu: Trang chủ, Về chúng tôi, Việc làm before role pages", async () => {
    mockApi({});
    renderAt("/about", "employer");
    await screen.findByRole("heading", { name: "Về Recruitment Cloud" });

    expect(navLabels()).toEqual(["Trang chủ", "Về chúng tôi", "Việc làm", "Công ty", "Tin tuyển dụng", "Hồ sơ nhận được"]);
  });

  it("candidate menu no longer has the recommendations page", async () => {
    mockApi({});
    renderAt("/about", "candidate");
    await screen.findByRole("heading", { name: "Về Recruitment Cloud" });

    expect(navLabels()).toEqual(["Trang chủ", "Về chúng tôi", "Việc làm", "Hồ sơ của tôi", "Việc đã nộp"]);
  });

  it("guest logo links home", async () => {
    mockApi({});
    renderAt("/about");
    expect(await screen.findByRole("link", { name: "Recruitment Cloud" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "Menu tài khoản" })).toBeNull();
  });

  it("employer logo opens a menu with job posts and received applications", async () => {
    mockApi({});
    const router = renderAt("/about", "employer");

    await userEvent.click(await screen.findByRole("button", { name: "Menu tài khoản" }));
    // Mantine đang chạy hiệu ứng mở menu nên mục còn bị coi là ẩn.
    expect(await screen.findByRole("menuitem", { name: "Đổi ảnh đại diện", hidden: true })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Hồ sơ nhận được", hidden: true }));

    expect(router.state.location.pathname).toBe("/employer/applications");
  });

  it("candidate logo menu links to recommended jobs", async () => {
    mockApi({});
    renderAt("/about", "candidate");

    await userEvent.click(await screen.findByRole("button", { name: "Menu tài khoản" }));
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
    await screen.findByRole("heading", { name: "Về Recruitment Cloud" });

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
    await screen.findByRole("heading", { name: "Về Recruitment Cloud" });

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

  it("without a profile it sends the user to create one first", async () => {
    const fetch = mockApi({});
    const router = renderAt("/about", "candidate");
    await screen.findByRole("heading", { name: "Về Recruitment Cloud" });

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

    await userEvent.click(within(footer).getByRole("link", { name: "Bảo mật" }));

    expect(router.state.location.pathname).toBe("/privacy");
    expect(await screen.findByRole("heading", { level: 1, name: "Chính sách bảo mật" })).toBeInTheDocument();
    expect(screen.getByText(/link tải chỉ dùng được trong 5 phút/)).toBeInTheDocument();
    expect(screen.getByText("Số điện thoại không chia sẻ với nhà tuyển dụng.")).toBeInTheDocument();
  });

  it("policy page lists numbered sections", async () => {
    mockApi({});
    renderAt("/policy");

    expect(await screen.findByRole("heading", { level: 1, name: "Chính sách sử dụng" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "1. Phạm vi" })).toBeInTheDocument();
    expect(screen.getByText("Không thu bất kỳ khoản phí nào của ứng viên.")).toBeInTheDocument();
  });
});
