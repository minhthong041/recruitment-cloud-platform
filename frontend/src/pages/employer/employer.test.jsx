import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import "../../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import { theme } from "../../theme.js";
import { toJobPayload } from "./JobFormPage.jsx";

const SUB = MOCK_SUBS.employer;
const ME = { id: SUB, email: "employer@example.com", role: "employer", is_active: true, has_profile: false, created_at: "2026-12-01T00:00:00Z" };
const COMPANY = { user_id: SUB, company_name: "Công ty ABC", description: null, website: null, logo_key: null, updated_at: null };
const CATALOG = {
  "GET /api/jobs/skills": [
    { id: 1, name: "Python", slug: "python" },
    { id: 2, name: "SQL", slug: "sql" },
  ],
  "GET /api/jobs/provinces": [{ code: "01", name: "Hà Nội" }],
  "GET /api/jobs/currencies": [{ id: 1, code: "VND", name: "Việt Nam đồng" }],
  "GET /api/jobs/work-models": [{ id: 1, name: "hybrid" }],
};
const JOB = {
  id: "5f0c6a52-0000-4000-8000-000000000001",
  employer_id: SUB,
  title: "Backend Developer",
  description: "Làm API",
  requirements: "Python",
  salary_min: "15000000.00",
  salary_max: "25000000.00",
  currency: "VND",
  work_model: "hybrid",
  employment_type: "FullTime",
  status: "Draft",
  province: { code: "01", name: "Hà Nội" },
  deadline: "2027-01-31",
  company_name: "Công ty ABC",
  company_logo_key: null,
  skills: [{ id: 1, name: "Python", slug: "python" }],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function renderAt(path) {
  sessionStorage.setItem(
    "rcp.mockUser",
    JSON.stringify({ sub: SUB, email: "employer@example.com", "cognito:groups": ["employer"] }),
  );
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

const page = (results) => ({ count: results.length, next: null, previous: null, results });

afterEach(() => vi.unstubAllGlobals());

describe("toJobPayload", () => {
  it("sends blank optional fields as null, money as strings, skill ids as numbers", () => {
    const payload = toJobPayload(
      {
        title: " Dev ",
        description: "d",
        requirements: "r",
        employment_type: "FullTime",
        work_model: "remote",
        province_code: "01",
        salary_min: "",
        salary_max: 25000000,
        currency: null,
        deadline: "",
        skill_ids: ["1", "2"],
      },
      "Open",
    );
    expect(payload).toMatchObject({
      title: "Dev",
      salary_min: null,
      salary_max: "25000000",
      currency: null,
      deadline: null,
      skill_ids: [1, 2],
      status: "Open",
    });
    expect(toJobPayload({ ...payload, skill_ids: [] })).not.toHaveProperty("status");
  });
});

describe("Hồ sơ công ty", () => {
  it("creates the profile when none exists; blank optional fields go as null", async () => {
    const fetch = mockApi({
      "GET /api/users/me": ME,
      "GET /api/users/me/company-profile": () => jsonResponse(404, { detail: "Chưa có hồ sơ công ty." }),
      "PUT /api/users/me/company-profile": ({ body }) => ({ user_id: SUB, ...body, updated_at: null }),
    });
    renderAt("/employer/company");
    const user = userEvent.setup();

    expect(await screen.findByText(/chưa có hồ sơ công ty/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Lưu" }));
    expect(await screen.findByText("Nhập tên công ty.")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Tên công ty/), "Công ty ABC");
    await user.click(screen.getByRole("button", { name: "Lưu" }));

    await waitFor(() => expect(callsTo(fetch, "PUT", "/api/users/me/company-profile")).toHaveLength(1));
    expect(callsTo(fetch, "PUT", "/api/users/me/company-profile")[0].body).toEqual({
      company_name: "Công ty ABC",
      description: null,
      website: null,
      logo_key: null,
    });
    await waitFor(() => expect(screen.queryByText(/chưa có hồ sơ công ty/i)).not.toBeInTheDocument());
  });

  it("shows API field errors under the field (website already used)", async () => {
    mockApi({
      "GET /api/users/me": ME,
      "GET /api/users/me/company-profile": COMPANY,
      "PUT /api/users/me/company-profile": () => jsonResponse(400, { website: ["Website này đã thuộc công ty khác."] }),
    });
    renderAt("/employer/company");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText(/Website/), "https://abc.vn");
    await user.click(screen.getByRole("button", { name: "Lưu" }));
    expect((await screen.findAllByText("Website này đã thuộc công ty khác.")).length).toBeGreaterThan(0);
  });
});

describe("Tin của tôi", () => {
  it("lists jobs, filters by status and closes a job after confirmation", async () => {
    const open = { ...JOB, id: "5f0c6a52-0000-4000-8000-000000000002", title: "Frontend Developer", status: "Open" };
    const fetch = mockApi({
      "GET /api/jobs/mine": ({ query }) => page(query.get("status") === "Open" ? [open] : [JOB, open]),
      "PATCH /api/jobs/5f0c6a52-0000-4000-8000-000000000002": ({ body }) => ({ ...open, ...body }),
    });
    renderAt("/employer/jobs");
    const user = userEvent.setup();

    expect(await screen.findByText("Backend Developer")).toBeInTheDocument();
    expect(screen.getByText("Frontend Developer")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Đang tuyển"));
    await waitFor(() => expect(screen.queryByText("Backend Developer")).not.toBeInTheDocument());
    expect(callsTo(fetch, "GET", "/api/jobs/mine").at(-1).url).toContain("status=Open");

    await user.click(screen.getByRole("button", { name: /Thao tác với tin Frontend Developer/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Đóng tin", hidden: true }));
    const dialog = await screen.findByRole("dialog");
    expect(callsTo(fetch, "PATCH", "/api/jobs/5f0c6a52-0000-4000-8000-000000000002")).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "Đóng tin" }));

    await waitFor(() =>
      expect(callsTo(fetch, "PATCH", "/api/jobs/5f0c6a52-0000-4000-8000-000000000002")[0].body).toEqual({ status: "Closed" }),
    );
  });

  it("withdraws a pending job back to draft", async () => {
    let job = { ...JOB, status: "Pending" };
    const fetch = mockApi({
      "GET /api/jobs/mine": () => page([job]),
      [`PATCH /api/jobs/${JOB.id}`]: ({ body }) => (job = { ...job, ...body }),
    });
    renderAt("/employer/jobs");
    const user = userEvent.setup();

    const withdraw = await screen.findByRole("button", { name: "Rút về nháp" });
    expect(screen.queryByRole("link", { name: "Sửa" })).toBeNull();
    await user.click(withdraw);

    expect(await screen.findByRole("link", { name: "Sửa" })).toBeInTheDocument();
    expect(callsTo(fetch, "PATCH", `/api/jobs/${JOB.id}`)[0].body).toEqual({ status: "Draft" });
  });

  it("locks the action menu while publishing so a double click sends one PATCH", async () => {
    let finish;
    const fetch = mockApi({
      "GET /api/jobs/mine": page([JOB]),
      [`PATCH /api/jobs/${JOB.id}`]: () => new Promise((resolve) => (finish = resolve)),
    });
    renderAt("/employer/jobs");
    const user = userEvent.setup();

    const actions = await screen.findByRole("button", { name: /Thao tác với tin Backend Developer/ });
    await user.click(actions);
    await user.click(await screen.findByRole("menuitem", { name: "Gửi duyệt", hidden: true }));

    await waitFor(() => expect(actions).toBeDisabled());
    expect(callsTo(fetch, "PATCH", `/api/jobs/${JOB.id}`)).toHaveLength(1);

    finish(jsonResponse(200, { ...JOB, status: "Pending" }));
    await waitFor(() => expect(actions).toBeEnabled());
  });

  it("shows empty state with a link to create a job", async () => {
    mockApi({ "GET /api/jobs/mine": page([]) });
    renderAt("/employer/jobs");
    expect(await screen.findByText("Chưa có tin nào")).toBeInTheDocument();
  });
});

describe("Đăng / sửa tin", () => {
  it("warns and blocks submit when the employer has no company profile", async () => {
    const fetch = mockApi({
      ...CATALOG,
      "GET /api/users/me/company-profile": () => jsonResponse(404, { detail: "Chưa có hồ sơ công ty." }),
    });
    renderAt("/employer/jobs/new");

    expect(await screen.findByText("Chưa có hồ sơ công ty")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tạo hồ sơ công ty" })).toHaveAttribute("href", "/employer/company");
    expect(screen.getByRole("button", { name: "Lưu nháp" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Gửi duyệt" })).toBeDisabled();
    expect(callsTo(fetch, "POST", "/api/jobs")).toHaveLength(0);
  });

  it("validates required fields before calling the API", async () => {
    const fetch = mockApi({ ...CATALOG, "GET /api/users/me/company-profile": COMPANY });
    renderAt("/employer/jobs/new");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Lưu nháp" }));
    expect(await screen.findByText("Nhập tiêu đề.")).toBeInTheDocument();
    expect(screen.getByText("Chọn tỉnh/thành.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/jobs")).toHaveLength(0);
  });

  it("saves a new draft and shows server field errors", async () => {
    let attempt = 0;
    const fetch = mockApi({
      ...CATALOG,
      "GET /api/users/me/company-profile": COMPANY,
      "POST /api/jobs": ({ body }) => {
        attempt += 1;
        return attempt === 1 ? jsonResponse(400, { deadline: ["Hạn nộp không được ở quá khứ."] }) : { ...JOB, ...body };
      },
      "GET /api/jobs/mine": page([]),
    });
    renderAt("/employer/jobs/new");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText(/Tiêu đề/), "Backend Developer");
    await user.click(screen.getAllByLabelText(/Loại công việc/)[0]);
    await user.click(await screen.findByRole("option", { name: "Toàn thời gian", hidden: true }));
    await user.click(screen.getAllByLabelText(/Hình thức làm việc/)[0]);
    await user.click(await screen.findByRole("option", { name: "Kết hợp", hidden: true }));
    await user.click(screen.getAllByLabelText(/Tỉnh\/thành/)[0]);
    await user.click(await screen.findByRole("option", { name: "Hà Nội", hidden: true }));
    await user.type(screen.getByLabelText(/Mô tả công việc/), "Làm API");
    await user.type(screen.getByLabelText(/Yêu cầu/), "Python");
    await user.type(screen.getByLabelText("Hạn nộp"), "2020-01-01");

    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    expect((await screen.findAllByText("Hạn nộp không được ở quá khứ.")).length).toBeGreaterThan(0);

    await user.clear(screen.getByLabelText("Hạn nộp"));
    await user.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await waitFor(() => expect(callsTo(fetch, "POST", "/api/jobs")).toHaveLength(2));
    expect(callsTo(fetch, "POST", "/api/jobs")[1].body).toMatchObject({
      title: "Backend Developer",
      status: "Draft",
      employment_type: "FullTime",
      work_model: "hybrid",
      province_code: "01",
      deadline: null,
      skill_ids: [],
    });
    expect(await screen.findByRole("heading", { name: "Tin tuyển dụng" })).toBeInTheDocument();
  });

  it("submits a draft from the edit page for review", async () => {
    const fetch = mockApi({
      ...CATALOG,
      [`GET /api/jobs/mine/${JOB.id}`]: JOB,
      [`PATCH /api/jobs/${JOB.id}`]: ({ body }) => ({ ...JOB, ...body }),
      "GET /api/jobs/mine": page([]),
    });
    renderAt(`/employer/jobs/${JOB.id}/edit`);
    const user = userEvent.setup();

    expect(await screen.findByDisplayValue("Backend Developer")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Gửi duyệt" }));

    await waitFor(() => expect(callsTo(fetch, "PATCH", `/api/jobs/${JOB.id}`)).toHaveLength(1));
    expect(callsTo(fetch, "PATCH", `/api/jobs/${JOB.id}`)[0].body).toMatchObject({
      status: "Pending",
      salary_min: "15000000",
      salary_max: "25000000",
      currency: "VND",
      skill_ids: [1],
    });
  });

  it("opens a closed job read-only", async () => {
    mockApi({ ...CATALOG, [`GET /api/jobs/mine/${JOB.id}`]: { ...JOB, status: "Closed" } });
    renderAt(`/employer/jobs/${JOB.id}/edit`);

    expect(await screen.findByText(/Tin đã đóng nên không sửa được nữa/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Tiêu đề/)).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Gửi duyệt" })).not.toBeInTheDocument();
  });
});

describe("Tin của tôi: phân trang", () => {
  it("steps back a page when the current page no longer exists", async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...JOB, id: `id-${i}`, title: `Tin ${i}`, status: "Open" }));
    let closed = false;
    mockApi({
      "GET /api/jobs/mine": ({ query }) => {
        const p = Number(query.get("page") ?? 1);
        if (closed) return p === 1 ? { count: 20, next: null, previous: null, results: many.slice(0, 20) } : jsonResponse(404, { detail: "Trang không tồn tại." });
        return { count: 21, next: null, previous: null, results: p === 1 ? many.slice(0, 20) : many.slice(20) };
      },
      "PATCH /api/jobs/id-20": () => {
        closed = true;
        return { ...many[20], status: "Closed" };
      },
    });
    renderAt("/employer/jobs");
    const user = userEvent.setup();

    await screen.findByText("Tin 0");
    await user.click(screen.getByRole("button", { name: "2" }));
    await screen.findByText("Tin 20");
    await user.click(screen.getByRole("button", { name: /Thao tác với tin Tin 20/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Đóng tin", hidden: true }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Đóng tin" }));

    expect(await screen.findByText("Tin 0")).toBeInTheDocument();
    expect(screen.queryByText("Không tải được dữ liệu")).not.toBeInTheDocument();
  });
});

it("shows the employer why a job was removed without offering edit or publish actions", async () => {
  const removed = { ...JOB, status: "Removed", removed_reason: "Nội dung sai lệch" };
  mockApi({ "GET /api/jobs/mine": page([removed]) });
  renderAt("/employer/jobs");
  const row = (await screen.findByText("Lý do gỡ: Nội dung sai lệch")).closest("li");
  expect(within(row).getByText("Đã gỡ")).toBeInTheDocument();
  expect(within(row).queryByRole("link", { name: "Sửa" })).not.toBeInTheDocument();
  expect(within(row).queryByLabelText(/Thao tác với tin/)).not.toBeInTheDocument();
});

it("keeps the old edit link read-only after removal", async () => {
  mockApi({ ...CATALOG, [`GET /api/jobs/mine/${JOB.id}`]: { ...JOB, status: "Removed", removed_reason: "Spam" } });
  renderAt(`/employer/jobs/${JOB.id}/edit`);
  expect(await screen.findByText(/Tin đã gỡ. Lý do gỡ: Spam/)).toBeInTheDocument();
  expect(screen.getByDisplayValue(JOB.title)).toBeDisabled();
});

it("shows the rejection reason and prevents direct publication of pending jobs", async () => {
  const pending = { ...JOB, id: "pending", title: "Đang xét", status: "Pending" };
  mockApi({ "GET /api/jobs/mine": page([pending, { ...JOB, rejection_reason: "Thiếu địa chỉ" }]) });
  renderAt("/employer/jobs");
  const row = within((await screen.findByText("Đang xét")).closest("li"));
  expect(row.getByText("Chờ duyệt")).toBeInTheDocument();
  expect(row.queryByRole("link")).not.toBeInTheDocument();
  expect(row.queryByLabelText(/Thao tác với tin/)).not.toBeInTheDocument();
  expect(screen.getByText("Lý do từ chối: Thiếu địa chỉ")).toBeInTheDocument();
});
