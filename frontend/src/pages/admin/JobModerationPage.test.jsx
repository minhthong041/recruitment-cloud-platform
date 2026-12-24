import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import "../../test/preloadPages.js";
import { theme } from "../../theme.js";

const job = { id: "001", title: "Frontend", company_name: "ABC", status: "Open", created_at: "2026-12-01T00:00:00Z" };
const remove = "/api/jobs/001/remove";
const list = "/api/jobs/admin";

function open(path = "/admin/jobs", role = "admin") {
  sessionStorage.setItem("rcp.mockUser", JSON.stringify({ sub: MOCK_SUBS[role], "cognito:groups": [role] }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider theme={theme}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </MantineProvider>,
  );
  return { router, user: userEvent.setup() };
}

afterEach(() => vi.unstubAllGlobals());

it("requires a reason, preserves it on failure and shows the removed status on success", async () => {
  let failed = false;
  const fetch = mockApi({
    [`GET ${list}`]: { count: 3, results: [job, { ...job, id: "2", status: "Draft" }, { ...job, id: "3", status: "Removed" }] },
    [`POST ${remove}`]: ({ body }) => {
      if (failed) return { ...job, status: "Removed", removed_reason: body.reason };
      failed = true;
      return jsonResponse(400, { detail: "Gỡ tin thất bại" });
    },
  });
  const { user } = open("/admin");
  await user.click(await screen.findByRole("link", { name: "Kiểm duyệt tin" }));
  await user.click(await screen.findByText("Gỡ tin"));
  const reason = await screen.findByLabelText(/Lý do gỡ/);
  await user.type(reason, "   ");
  await user.click(screen.getByText("Xác nhận gỡ"));
  expect(await screen.findByText("Vui lòng nhập lý do gỡ tin.")).toBeInTheDocument();
  expect(callsTo(fetch, "POST", remove)).toHaveLength(0);
  await user.type(reason, "Spam ");
  await user.click(screen.getByText("Xác nhận gỡ"));
  expect(await screen.findByText("Gỡ tin thất bại")).toBeInTheDocument();
  expect(reason.value.trim()).toBe("Spam");
  await user.click(screen.getByText("Xác nhận gỡ"));
  const row = (await screen.findByText("Spam")).closest("tr");
  expect(within(row).getByText("Đã gỡ")).toBeInTheDocument();
  expect(screen.queryByText("Gỡ tin")).not.toBeInTheDocument();
  expect(callsTo(fetch, "POST", remove).at(-1).body).toEqual({ reason: "Spam" });
});

it("keeps the query and moves back when removing the last closed job on page two", async () => {
  const fetch = mockApi({
    [`GET ${list}`]: ({ query }) => query.get("page") === "2"
      ? { count: 21, results: [{ ...job, status: "Closed" }] }
      : { count: 20, results: [{ ...job, id: "4", title: "Backend", status: "Closed" }] },
    [`POST ${remove}`]: { ...job, status: "Removed", removed_reason: "Spam" },
  });
  const { router, user } = open("/admin/jobs?status=Closed&q=ABC&page=2");
  await user.click(await screen.findByText("Gỡ tin"));
  await user.type(await screen.findByLabelText(/Lý do gỡ/), "Spam");
  await user.click(screen.getByText("Xác nhận gỡ"));
  expect(await screen.findByText("Backend")).toBeInTheDocument();
  expect(router.state.location.search).toBe("?status=Closed&q=ABC&page=1");
  expect(callsTo(fetch, "GET", list).at(-1).url).toContain("status=Closed");
});

it("retries a failed request and resets the page on search or filter change", async () => {
  let attempts = 0;
  mockApi({ [`GET ${list}`]: () => ++attempts === 1 ? jsonResponse(500, {}) : { count: 0, results: [] } });
  const { router, user } = open("/admin/jobs?page=2");
  await user.click(await screen.findByText("Thử lại"));
  expect(await screen.findByText("Không tìm thấy tin tuyển dụng")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Tiêu đề hoặc công ty"), " ABC {Enter}");
  await waitFor(() => expect(router.state.location.search).toBe("?q=ABC"));
  await user.selectOptions(screen.getByLabelText("Trạng thái"), "Removed");
  expect(router.state.location.search).toBe("?q=ABC&status=Removed");
});

it("denies employer access before loading the list", async () => {
  const fetch = mockApi({});
  open("/admin/jobs", "employer");
  expect(await screen.findByText("403")).toBeInTheDocument();
  expect(callsTo(fetch, "GET", list)).toHaveLength(0);
});

it.each(["approve", "reject"])("reviews a pending job via %s after reading its content", async (action) => {
  const pending = { ...job, status: "Pending", description: "Viết API", requirements: "Biết Python", updated_at: "2026-12-01T08:00:00.123456+07:00",
    work_model: "hybrid", employment_type: "FullTime", salary_min: "20000000.00", salary_max: null, currency: "VND" };
  const path = `/api/jobs/${job.id}/${action}`;
  const fetch = mockApi({
    [`GET ${list}`]: { count: 1, results: [pending] },
    [`POST ${path}`]: { ...pending, status: action === "approve" ? "Open" : "Draft" },
  });
  const { user } = open();
  await user.click(await screen.findByText("Xem và duyệt"));
  expect(await screen.findByText("Viết API")).toBeInTheDocument();
  expect(screen.getByText("Biết Python")).toBeInTheDocument();
  expect(screen.getByText("Kết hợp · Toàn thời gian")).toBeInTheDocument();
  expect(screen.getByText("Lương: Từ 20.000.000 VND")).toBeInTheDocument();
  if (action === "reject") {
    await user.click(screen.getByText("Từ chối"));
    expect(await screen.findByText("Vui lòng nhập lý do từ chối.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", path)).toHaveLength(0);
    await user.type(screen.getByLabelText("Lý do từ chối"), " Thiếu địa chỉ ");
    await user.click(screen.getByText("Từ chối"));
  } else {
    await user.click(screen.getByText("Duyệt và đăng"));
  }
  const table = within(screen.getByRole("table"));
  expect(await table.findByText(action === "approve" ? "Đang tuyển" : "Nháp")).toBeInTheDocument();
  expect(callsTo(fetch, "POST", path)[0].body).toEqual({
    updated_at: pending.updated_at, ...(action === "reject" && { reason: "Thiếu địa chỉ" }),
  });
});

it("reloads the list when another admin already removed the job", async () => {
  let removed = false;
  const fetch = mockApi({
    [`GET ${list}`]: () => ({ count: 1, results: [removed ? { ...job, status: "Removed", removed_reason: "Trùng tin" } : job] }),
    [`POST ${remove}`]: () => {
      removed = true;
      return jsonResponse(400, { detail: ["Tin đã bị gỡ trước đó."] });
    },
  });
  const { user } = open();
  await user.click(await screen.findByText("Gỡ tin"));
  await user.type(await screen.findByLabelText(/Lý do gỡ/), "Spam");
  await user.click(screen.getByText("Xác nhận gỡ"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Tin đã bị gỡ trước đó.");
  await waitFor(() => expect(screen.queryByText("Xác nhận gỡ")).not.toBeInTheDocument());
  const row = screen.getByText("Trùng tin").closest("tr");
  expect(within(row).getByText("Đã gỡ")).toBeInTheDocument();
  expect(callsTo(fetch, "GET", list)).toHaveLength(2);
});

it("closes the review dialog when the pending job was approved by another admin", async () => {
  let approved = false;
  const pending = { ...job, status: "Pending" };
  mockApi({
    [`GET ${list}`]: () => ({ count: 1, results: [approved ? job : pending] }),
    "POST /api/jobs/001/reject": () => {
      approved = true;
      return jsonResponse(404, { detail: "Không tìm thấy." });
    },
  });
  const { user } = open();
  await user.click(await screen.findByText("Xem và duyệt"));
  await user.type(await screen.findByLabelText(/Lý do từ chối/), "Thiếu mô tả");
  await user.click(screen.getByText("Từ chối"));
  await waitFor(() => expect(screen.queryByText("Duyệt và đăng")).not.toBeInTheDocument());
  expect(screen.getByRole("alert")).toHaveTextContent("đã đổi trạng thái");
  expect(screen.queryByText("Xem và duyệt")).not.toBeInTheDocument();
  expect(screen.getByText("Gỡ tin")).toBeInTheDocument();
});

it("keeps the review dialog open when the job is still pending", async () => {
  const pending = { ...job, status: "Pending" };
  const fetch = mockApi({
    [`GET ${list}`]: { count: 1, results: [pending] },
    "POST /api/jobs/001/approve": jsonResponse(400, { detail: ["Tin đã hết hạn. Hãy từ chối để nhà tuyển dụng sửa hạn nộp."] }),
  });
  const { user } = open();
  await user.click(await screen.findByText("Xem và duyệt"));
  await user.click(await screen.findByText("Duyệt và đăng"));
  expect(await screen.findByText(/Tin đã hết hạn/)).toBeInTheDocument();
  await waitFor(() => expect(callsTo(fetch, "GET", list)).toHaveLength(2));
  expect(screen.getByText("Duyệt và đăng")).toBeInTheDocument();
});

it("shows the new content and approves that version when the owner edited the job meanwhile", async () => {
  let current = { ...job, status: "Pending", description: "Bản cũ", updated_at: "t1" };
  const path = "/api/jobs/001/approve";
  const fetch = mockApi({
    [`GET ${list}`]: () => ({ count: 1, results: [current] }),
    [`POST ${path}`]: ({ body }) =>
      body.updated_at === current.updated_at
        ? { ...current, status: "Open" }
        : jsonResponse(400, { detail: ["Tin vừa được nhà tuyển dụng sửa. Hãy đọc lại nội dung mới."] }),
  });
  const { user } = open();
  await user.click(await screen.findByText("Xem và duyệt"));
  expect(await screen.findByText("Bản cũ")).toBeInTheDocument();
  current = { ...current, description: "Bản mới", updated_at: "t2" };
  await user.click(screen.getByText("Duyệt và đăng"));
  expect(await screen.findByText("Bản mới")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Hãy đọc lại nội dung mới");
  await user.click(screen.getByText("Duyệt và đăng"));
  expect(await within(screen.getByRole("table")).findByText("Đang tuyển")).toBeInTheDocument();
  expect(callsTo(fetch, "POST", path).map((call) => call.body.updated_at)).toEqual(["t1", "t2"]);
});
