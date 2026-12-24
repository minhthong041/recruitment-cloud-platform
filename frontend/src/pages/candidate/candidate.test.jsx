import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import "../../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import { theme } from "../../theme.js";

const SUB = MOCK_SUBS.candidate;
const JOB_ID = "5f0c6a52-0000-4000-8000-000000000001";
const ME = { id: SUB, email: "candidate@example.com", role: "candidate", is_active: true, created_at: "2026-12-01T00:00:00Z" };
const PROFILE = {
  user_id: SUB,
  full_name: "Nguyễn Văn An",
  phone_number: "0901234567",
  avatar_key: null,
  experience_years: 2,
  bio: null,
  updated_at: "2026-12-01T00:00:00Z",
};
const APPLICATION = {
  id: "a1a1a1a1-0000-4000-8000-000000000001",
  job_id: JOB_ID,
  job_title: "Backend Developer",
  employer_id: MOCK_SUBS.employer,
  candidate_id: SUB,
  candidate_name: "Nguyễn Văn An",
  candidate_email: "candidate@example.com",
  cv_key: `cv/${SUB}/x.pdf`,
  cover_letter: "Xin chào",
  status: "Interviewing",
  applied_at: "2026-12-05T03:00:00Z",
  updated_at: null,
};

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

function pdf() {
  return new File([new Uint8Array(100)], "cv.pdf", { type: "application/pdf" });
}

afterEach(() => vi.unstubAllGlobals());

describe("Hồ sơ của tôi", () => {
  it("new candidate creates profile; PUT sends null for blank fields; other tabs unlock", async () => {
    const fetch = mockApi({
      "GET /api/users/me": { ...ME, has_profile: false },
      "PUT /api/users/me/candidate-profile": ({ body }) => ({ ...PROFILE, ...body }),
    });
    renderAt("/candidate/profile");

    expect(await screen.findByText(/Bạn chưa có hồ sơ/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Kỹ năng" })).toBeDisabled();
    expect(callsTo(fetch, "GET", "/api/users/me")[0].headers.get("x-user-sub")).toBe(SUB);

    await userEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect(await screen.findByText("Nhập họ tên.")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Họ và tên/), "  Nguyễn Văn An ");
    await userEvent.click(screen.getByRole("button", { name: "Lưu" }));

    await waitFor(() => expect(screen.getByRole("tab", { name: "Kỹ năng" })).not.toBeDisabled());
    expect(callsTo(fetch, "PUT", "/api/users/me/candidate-profile")[0].body).toEqual({
      full_name: "Nguyễn Văn An",
      phone_number: null,
      experience_years: null,
      bio: null,
      avatar_key: null,
    });
  });

  it("shows server field errors under inputs", async () => {
    mockApi({
      "GET /api/users/me": { ...ME, has_profile: true },
      "GET /api/users/me/candidate-profile": PROFILE,
      "PUT /api/users/me/candidate-profile": jsonResponse(400, { phone_number: ["Số điện thoại đã được dùng cho tài khoản khác."] }),
    });
    renderAt("/candidate/profile");

    expect(await screen.findByDisplayValue("Nguyễn Văn An")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect((await screen.findAllByText("Số điện thoại đã được dùng cho tài khoản khác.")).length).toBeGreaterThan(0);
  });

  it("shows error when the user has no role group", async () => {
    mockApi({ "GET /api/users/me": jsonResponse(403, { detail: "Tài khoản chưa được gán vai trò ứng viên hoặc nhà tuyển dụng." }) });
    renderAt("/candidate/profile");
    expect(await screen.findByText(/chưa được gán vai trò/)).toBeInTheDocument();
  });

  it("skills tab replaces the whole list", async () => {
    const fetch = mockApi({
      "GET /api/users/me": { ...ME, has_profile: true },
      "GET /api/users/me/candidate-profile": PROFILE,
      "GET /api/jobs/skills": [
        { id: 1, name: "Python", slug: "python" },
        { id: 2, name: "SQL", slug: "sql" },
      ],
      "GET /api/users/me/skills": [{ skill_id: 1, years_of_experience: 2, name: "Python", slug: "python" }],
      "PUT /api/users/me/skills": ({ body }) => body.map((item) => ({ ...item, name: null, slug: null })),
    });
    renderAt("/candidate/profile");

    await userEvent.click(await screen.findByRole("tab", { name: "Kỹ năng" }));
    const years = await screen.findByLabelText("Số năm kinh nghiệm Python");
    expect(years).toHaveValue("2");
    await userEvent.clear(years);
    await userEvent.type(years, "3");
    await userEvent.click(screen.getByRole("button", { name: "Lưu kỹ năng" }));

    await waitFor(() => expect(callsTo(fetch, "PUT", "/api/users/me/skills")).toHaveLength(1));
    expect(callsTo(fetch, "PUT", "/api/users/me/skills")[0].body).toEqual([{ skill_id: 1, years_of_experience: 3 }]);
  });

  it("skills tab reports Job Service errors", async () => {
    mockApi({
      "GET /api/users/me": { ...ME, has_profile: true },
      "GET /api/users/me/candidate-profile": PROFILE,
      "GET /api/jobs/skills": jsonResponse(503, { detail: "Job Service tạm thời không trả lời." }),
      "GET /api/users/me/skills": [],
    });
    renderAt("/candidate/profile");
    await userEvent.click(await screen.findByRole("tab", { name: "Kỹ năng" }));
    expect(await screen.findByText("Job Service tạm thời không trả lời.")).toBeInTheDocument();
  });

  it("experiences: validates dates and creates", async () => {
    const created = { id: 7, company_name: "ABC", job_title: "Dev", start_date: "2024-01-01", end_date: null, description: null };
    const fetch = mockApi({
      "GET /api/users/me": { ...ME, has_profile: true },
      "GET /api/users/me/candidate-profile": PROFILE,
      "GET /api/users/me/experiences": [],
      "POST /api/users/me/experiences": created,
    });
    renderAt("/candidate/profile");

    await userEvent.click(await screen.findByRole("tab", { name: "Kinh nghiệm" }));
    expect(await screen.findByText("Chưa có kinh nghiệm làm việc")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Thêm kinh nghiệm" }));

    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Công ty/), "ABC");
    await userEvent.type(within(dialog).getByLabelText(/Chức danh/), "Dev");
    await userEvent.type(within(dialog).getByLabelText(/Từ ngày/), "2024-01-01");
    await userEvent.type(within(dialog).getByLabelText(/Đến ngày/), "2023-01-01");
    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    expect(await within(dialog).findByText("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/users/me/experiences")).toHaveLength(0);

    await userEvent.clear(within(dialog).getByLabelText(/Đến ngày/));
    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));

    expect(await screen.findByText("ABC")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/users/me/experiences")[0].body).toEqual({
      company_name: "ABC",
      job_title: "Dev",
      start_date: "2024-01-01",
      end_date: null,
      description: null,
    });
  });
});

describe("Địa chỉ", () => {
  it("picks province then ward and creates an address", async () => {
    const fetch = mockApi({
      "GET /api/users/me": { ...ME, has_profile: false },
      "GET /api/users/me/addresses": [],
      "GET /api/users/provinces": [{ code: "01", name: "Hà Nội" }],
      "GET /api/users/provinces/01/wards": [{ code: "00004", name: "Phường Ba Đình", province_code: "01" }],
      "POST /api/users/me/addresses": ({ body }) => ({
        id: 3,
        ward: { code: body.ward_code, name: "Phường Ba Đình", province_code: "01" },
        province: { code: "01", name: "Hà Nội" },
        address_line_text1: body.address_line_text1,
        address_line_text2: body.address_line_text2,
        full_address_text: "Số 12 Nguyễn Trãi, Phường Ba Đình, Hà Nội",
      }),
    });
    renderAt("/candidate/profile");

    await userEvent.click(await screen.findByRole("tab", { name: "Địa chỉ" }));
    await userEvent.click(await screen.findByRole("button", { name: "Thêm địa chỉ" }));
    const dialog = await screen.findByRole("dialog");

    // Mantine Select (searchable): gõ để lọc rồi chọn bằng bàn phím (dropdown trong jsdom còn đang transition).
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Tỉnh\/thành/ }), "Hà{ArrowDown}{Enter}");
    const ward = within(dialog).getByRole("textbox", { name: /Xã\/phường/ });
    await waitFor(() => expect(ward).not.toBeDisabled());
    await userEvent.type(ward, "Ba{ArrowDown}{Enter}");
    await userEvent.type(within(dialog).getByLabelText(/Số nhà, tên đường/), "Số 12 Nguyễn Trãi");
    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));

    expect(await screen.findByText("Số 12 Nguyễn Trãi, Phường Ba Đình, Hà Nội")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/users/me/addresses")[0].body).toEqual({
      ward_code: "00004",
      address_line_text1: "Số 12 Nguyễn Trãi",
      address_line_text2: null,
    });
  });
});

describe("Việc đã nộp", () => {
  it("lists applications with filter from the URL", async () => {
    const fetch = mockApi({
      "GET /api/applications/mine": { count: 1, next: null, previous: null, results: [APPLICATION] },
    });
    renderAt("/candidate/applications?status=Interviewing");

    expect(await screen.findByRole("link", { name: "Backend Developer" })).toHaveAttribute("href", `/jobs/${JOB_ID}`);
    expect(screen.getByText("Phỏng vấn", { selector: ".mantine-Badge-label" })).toBeInTheDocument();
    const query = new URL(callsTo(fetch, "GET", "/api/applications/mine")[0].url, "http://x").searchParams;
    expect(query.get("status")).toBe("Interviewing");
    expect(query.get("page")).toBe("1");
  });

  it("shows empty state", async () => {
    mockApi({ "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] } });
    renderAt("/candidate/applications");
    expect(await screen.findByText("Bạn chưa nộp hồ sơ nào")).toBeInTheDocument();
  });

  it("opens detail with status history", async () => {
    mockApi({
      "GET /api/applications/mine": { count: 1, next: null, previous: null, results: [APPLICATION] },
      [`GET /api/applications/${APPLICATION.id}`]: {
        ...APPLICATION,
        history: [
          { id: "h1", old_status: null, new_status: "Pending", changed_by: SUB, note: null, changed_at: "2026-12-05T03:00:00Z" },
          {
            id: "h2",
            old_status: "Pending",
            new_status: "Interviewing",
            changed_by: MOCK_SUBS.employer,
            note: "Phỏng vấn 9h thứ Hai",
            changed_at: "2026-12-06T03:00:00Z",
          },
        ],
      },
    });
    renderAt("/candidate/applications");

    await userEvent.click(await screen.findByRole("button", { name: "Chi tiết" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Phỏng vấn 9h thứ Hai")).toBeInTheDocument();
    expect(within(dialog).getByText("Xin chào")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Xem CV đã nộp" })).toBeInTheDocument();
  });
});

// Trang chi tiết tin (việc 30) tải tin trước khi hiện nút nộp hồ sơ.
const JOB_ROUTE = {
  [`GET /api/jobs/${JOB_ID}`]: {
    id: JOB_ID,
    employer_id: MOCK_SUBS.employer,
    title: "Backend Developer",
    description: "Làm API",
    requirements: "Python",
    salary_min: null,
    salary_max: null,
    currency: null,
    work_model: "hybrid",
    employment_type: "FullTime",
    status: "Open",
    province: { code: "01", name: "Hà Nội" },
    deadline: null,
    company_name: "Công ty ABC",
    company_logo_key: null,
    skills: [],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
};

describe("Nộp hồ sơ", () => {
  it("guest is asked to log in", async () => {
    mockApi({ ...JOB_ROUTE });
    renderAt(`/jobs/${JOB_ID}`, null);
    expect(await screen.findByRole("button", { name: "Đăng nhập để nộp hồ sơ" })).toBeInTheDocument();
  });

  it("employer does not see the button", async () => {
    const fetch = mockApi({ ...JOB_ROUTE });
    renderAt(`/jobs/${JOB_ID}`, "employer");
    await screen.findByRole("heading", { name: "Backend Developer" });
    expect(screen.queryByRole("button", { name: /nộp hồ sơ/i })).toBeNull();
    expect(callsTo(fetch, "GET", "/api/applications/mine")).toHaveLength(0);
  });

  it("shows already applied", async () => {
    const fetch = mockApi({ ...JOB_ROUTE, "GET /api/applications/mine": { count: 1, next: null, previous: null, results: [APPLICATION] } });
    renderAt(`/jobs/${JOB_ID}`);
    expect(await screen.findByRole("link", { name: "Đã nộp hồ sơ" })).toHaveAttribute("href", "/candidate/applications");
    expect(callsTo(fetch, "GET", "/api/applications/mine")[0].url).toContain(`job_id=${JOB_ID}`);
  });

  it("uploads CV then submits the application", async () => {
    const s3 = "https://cv.s3.ap-southeast-1.amazonaws.com/";
    const key = `cv/${SUB}/b2b2b2b2-0000-4000-8000-000000000001.pdf`;
    const fetch = mockApi({
      ...JOB_ROUTE,
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
      "POST /api/applications/uploads": { key, url: s3, fields: { key }, max_size_bytes: 5242880, expires_in: 300, public_url: null },
      [`POST ${s3}`]: new Response(null, { status: 204 }),
      "POST /api/applications": ({ body }) => ({ ...APPLICATION, ...body, status: "Pending" }),
    });
    renderAt(`/jobs/${JOB_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Nộp hồ sơ" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Nộp hồ sơ" }));
    expect(await within(dialog).findByText("Chưa chọn file.")).toBeInTheDocument();
    expect(within(dialog).getByText("Cần đồng ý chia sẻ email để nộp hồ sơ.")).toBeInTheDocument();

    await userEvent.upload(dialog.querySelector('input[type="file"]'), pdf());
    await userEvent.type(within(dialog).getByLabelText("Thư giới thiệu"), "Em muốn ứng tuyển");
    await userEvent.click(within(dialog).getByRole("checkbox"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Nộp hồ sơ" }));

    expect(await screen.findByRole("link", { name: "Đã nộp hồ sơ" })).toBeInTheDocument();
    expect(callsTo(fetch, "POST", "/api/applications/uploads")[0].body).toEqual({ purpose: "cv", content_type: "application/pdf" });
    expect(callsTo(fetch, "POST", "/api/applications")[0].body).toEqual({
      job_id: JOB_ID,
      cv_key: key,
      cover_letter: "Em muốn ứng tuyển",
    });
    // Tracking cho Recommendation Service: mở tin (VIEW) rồi nộp thành công (APPLY).
    expect(callsTo(fetch, "POST", "/api/recommendations/events").map((call) => call.body)).toEqual([
      { job_id: JOB_ID, event_type: "VIEW", source: "job_detail" },
      { job_id: JOB_ID, event_type: "APPLY", source: "job_detail" },
    ]);
  });

  it("links to profile when the candidate has no profile; retry reuses the uploaded CV", async () => {
    const s3 = "https://cv.s3.ap-southeast-1.amazonaws.com/";
    const key = `cv/${SUB}/c3c3c3c3-0000-4000-8000-000000000001.pdf`;
    const fetch = mockApi({
      ...JOB_ROUTE,
      "GET /api/applications/mine": { count: 0, next: null, previous: null, results: [] },
      "POST /api/applications/uploads": { key, url: s3, fields: { key }, max_size_bytes: 5242880, expires_in: 300, public_url: null },
      [`POST ${s3}`]: () => new Response(null, { status: 204 }),
      "POST /api/applications": () => jsonResponse(400, { detail: "Bạn cần tạo hồ sơ ứng viên trước khi nộp." }),
    });
    renderAt(`/jobs/${JOB_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Nộp hồ sơ" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.upload(dialog.querySelector('input[type="file"]'), pdf());
    await userEvent.click(within(dialog).getByRole("checkbox"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Nộp hồ sơ" }));

    expect(await within(dialog).findByRole("link", { name: "Cập nhật hồ sơ" })).toHaveAttribute("href", "/candidate/profile");
    await userEvent.click(within(dialog).getByRole("button", { name: "Nộp hồ sơ" }));
    await waitFor(() => expect(callsTo(fetch, "POST", "/api/applications")).toHaveLength(2));
    expect(callsTo(fetch, "POST", "/api/applications/uploads")).toHaveLength(1);
  });
});

const INTERVIEW = {
  id: "i1",
  application_id: APPLICATION.id,
  scheduled_at: "2099-01-05T02:00:00Z",
  duration_minutes: 45,
  mode: "Onsite",
  location: "Tầng 5, 1 Lê Duẩn",
  note: "Mang CCCD",
  status: "Proposed",
  candidate_note: null,
  created_at: "2026-12-23T03:00:00Z",
  updated_at: null,
};
const INTERVIEW_PATH = `/api/applications/${APPLICATION.id}/interview`;

async function openDetail(routes, application = APPLICATION) {
  const fetch = mockApi({
    "GET /api/applications/mine": { count: 1, next: null, previous: null, results: [application] },
    [`GET /api/applications/${application.id}`]: { ...application, history: [] },
    ...routes,
  });
  renderAt("/candidate/applications");
  await userEvent.click(await screen.findByRole("button", { name: "Chi tiết" }));
  return { fetch, dialog: await screen.findByRole("dialog") };
}

describe("lịch phỏng vấn của ứng viên", () => {
  it("shows the schedule in VN time and confirms it", async () => {
    const { fetch, dialog } = await openDetail({
      [`GET ${INTERVIEW_PATH}`]: INTERVIEW,
      [`POST ${INTERVIEW_PATH}/response`]: { ...INTERVIEW, status: "Confirmed" },
    });

    expect(await within(dialog).findByText(/Thứ Hai, 05\/01\/2099 09:00 \(giờ VN\)/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Tầng 5, 1 Lê Duẩn/)).toBeInTheDocument();
    expect(within(dialog).getByText("Mang CCCD")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Xác nhận tham gia" }));

    expect(await within(dialog).findByText("Đã xác nhận tham gia")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", `${INTERVIEW_PATH}/response`)[0].body).toEqual({ accept: true, candidate_note: null });
    expect(within(dialog).queryByRole("button", { name: "Xác nhận tham gia" })).not.toBeInTheDocument();
  });

  it("declines with a note and shows note errors from the API", async () => {
    let calls = 0;
    const { fetch, dialog } = await openDetail({
      [`GET ${INTERVIEW_PATH}`]: INTERVIEW,
      [`POST ${INTERVIEW_PATH}/response`]: ({ body }) => {
        calls += 1;
        return calls === 1
          ? jsonResponse(400, { candidate_note: ["Tối đa 1000 ký tự."] })
          : { ...INTERVIEW, status: "Declined", candidate_note: body.candidate_note };
      },
    });

    await userEvent.click(await within(dialog).findByRole("button", { name: "Không tham gia được" }));
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn cho nhà tuyển dụng/), "  Xin dời sang chiều.  ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Từ chối lịch" }));
    expect(await within(dialog).findByText("Tối đa 1000 ký tự.")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Từ chối lịch" }));
    expect(await within(dialog).findByText("Bạn đã từ chối lịch")).toBeInTheDocument();
    expect(within(dialog).getByText("Xin dời sang chiều.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", `${INTERVIEW_PATH}/response`)[1].body).toEqual({
      accept: false,
      candidate_note: "Xin dời sang chiều.",
    });
  });

  it("drops the decline note after going back and confirming", async () => {
    const { fetch, dialog } = await openDetail({
      [`GET ${INTERVIEW_PATH}`]: INTERVIEW,
      [`POST ${INTERVIEW_PATH}/response`]: { ...INTERVIEW, status: "Confirmed" },
    });

    await userEvent.click(await within(dialog).findByRole("button", { name: "Không tham gia được" }));
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn cho nhà tuyển dụng/), "Xin dời sang chiều.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Quay lại" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Xác nhận tham gia" }));

    expect(await within(dialog).findByText("Đã xác nhận tham gia")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", `${INTERVIEW_PATH}/response`)[0].body).toEqual({ accept: true, candidate_note: null });
  });

  it("has no response buttons when there is no schedule or the application is closed", async () => {
    const { dialog } = await openDetail(
      { [`GET ${INTERVIEW_PATH}`]: INTERVIEW },
      { ...APPLICATION, status: "Rejected" },
    );
    expect(await within(dialog).findByText("Mang CCCD")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Xác nhận tham gia" })).not.toBeInTheDocument();
    expect(within(dialog).getByText("Hồ sơ đã có kết quả")).toBeInTheDocument();
    expect(within(dialog).queryByText("Chờ bạn xác nhận")).not.toBeInTheDocument();
  });

  it("hides response buttons for a pending schedule that is already past", async () => {
    const { dialog } = await openDetail({
      [`GET ${INTERVIEW_PATH}`]: { ...INTERVIEW, scheduled_at: "2020-01-05T02:00:00Z" },
    });
    expect(await within(dialog).findByText(/Lịch đã qua giờ/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Xác nhận tham gia" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Không tham gia được" })).not.toBeInTheDocument();
  });

  it("shows nothing about interviews before one is scheduled", async () => {
    const { dialog } = await openDetail({});
    expect(await within(dialog).findByRole("button", { name: "Xem CV đã nộp" })).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).queryByText("Lịch phỏng vấn")).not.toBeInTheDocument());
  });
});
