import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, MOCK_SUBS } from "../../auth/AuthProvider.jsx";
import { routes } from "../../router.jsx";
import "../../test/preloadPages.js";
import { callsTo, jsonResponse, mockApi } from "../../test/fetchMock.js";
import { theme } from "../../theme.js";

const SUB = MOCK_SUBS.employer;
const CANDIDATE = MOCK_SUBS.candidate;
const JOB_ID = "5f0c6a52-0000-4000-8000-000000000001";
const APP_ID = "a1a1a1a1-0000-4000-8000-000000000001";
const APPLICATION = {
  id: APP_ID,
  job_id: JOB_ID,
  job_title: "Backend Developer",
  employer_id: SUB,
  candidate_id: CANDIDATE,
  candidate_name: "Nguyễn Văn An",
  candidate_email: "an@example.com",
  cv_key: `cv/${CANDIDATE}/x.pdf`,
  cover_letter: "Em mong được phỏng vấn.",
  status: "Pending",
  applied_at: "2026-12-05T03:00:00Z",
  updated_at: null,
};
const HISTORY_0 = {
  id: "h0",
  old_status: null,
  new_status: "Pending",
  changed_by: CANDIDATE,
  note: null,
  changed_at: "2026-12-05T03:00:00Z",
};
const DETAIL = { ...APPLICATION, history: [HISTORY_0] };
const PROFILE = {
  user_id: CANDIDATE,
  full_name: "Nguyễn Văn An",
  avatar_key: null,
  experience_years: 2,
  bio: "Lập trình viên Python.",
  skills: [{ skill_id: 1, years_of_experience: 2, name: "Python", slug: "python" }],
  experiences: [{ id: 1, company_name: "Công ty X", job_title: "Intern", start_date: "2025-01-01", end_date: null }],
};
const MY_JOBS = {
  count: 2,
  next: null,
  previous: null,
  results: [
    { id: JOB_ID, title: "Backend Developer", status: "Open" },
    { id: "5f0c6a52-0000-4000-8000-000000000002", title: "Frontend Developer", status: "Open" },
  ],
};
const page = (results) => ({ count: results.length, next: null, previous: null, results });

function renderAt(path, role = "employer") {
  sessionStorage.setItem(
    "rcp.mockUser",
    JSON.stringify({ sub: MOCK_SUBS[role], email: `${role}@example.com`, "cognito:groups": [role] }),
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

afterEach(() => {
  vi.unstubAllGlobals();
  notifications.clean();
});

describe("employer received applications", () => {
  it("lists applications with filters from the URL", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": MY_JOBS,
      "GET /api/applications/received": page([APPLICATION]),
    });
    const router = renderAt(`/employer/applications?job_id=${JOB_ID}&status=Pending`);

    expect(await screen.findByText("Nguyễn Văn An")).toBeInTheDocument();
    expect(screen.getByText("an@example.com")).toBeInTheDocument();
    const [call] = callsTo(fetch, "GET", "/api/applications/received");
    const query = new URL(call.url, "http://localhost").searchParams;
    expect(query.get("job_id")).toBe(JOB_ID);
    expect(query.get("status")).toBe("Pending");
    expect(query.get("page_size")).toBe("20");

    await userEvent.click(screen.getByRole("link", { name: "Nguyễn Văn An" }));
    expect(router.state.location.pathname).toBe(`/employer/applications/${APP_ID}`);
  });

  it("ignores an invalid job_id in the URL", async () => {
    const fetch = mockApi({
      "GET /api/jobs/mine": MY_JOBS,
      "GET /api/applications/received": page([]),
    });
    renderAt("/employer/applications?job_id=abc");
    expect(await screen.findByText("Chưa có hồ sơ nào")).toBeInTheDocument();
    const [call] = callsTo(fetch, "GET", "/api/applications/received");
    expect(new URL(call.url, "http://localhost").searchParams.has("job_id")).toBe(false);
  });

  it("still lists applications when loading my jobs fails", async () => {
    mockApi({
      "GET /api/jobs/mine": jsonResponse(503, { detail: "Job Service lỗi" }),
      "GET /api/applications/received": page([APPLICATION]),
    });
    renderAt("/employer/applications");
    expect(await screen.findByText("Nguyễn Văn An")).toBeInTheDocument();
  });

  it("shows empty state for a filter", async () => {
    mockApi({
      "GET /api/jobs/mine": MY_JOBS,
      "GET /api/applications/received": page([]),
    });
    renderAt("/employer/applications?status=Approved");
    expect(await screen.findByText("Không có hồ sơ phù hợp bộ lọc")).toBeInTheDocument();
  });

  it("candidate cannot open the employer page", async () => {
    const fetch = mockApi({});
    renderAt("/employer/applications", "candidate");
    await waitFor(() => expect(screen.queryByText("Hồ sơ nhận được")).not.toBeInTheDocument());
    expect(callsTo(fetch, "GET", "/api/applications/received")).toHaveLength(0);
  });
});

describe("employer application detail", () => {
  it("shows candidate profile, cover letter and history", async () => {
    mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
    });
    renderAt(`/employer/applications/${APP_ID}`);

    expect(await screen.findByText("Em mong được phỏng vấn.")).toBeInTheDocument();
    expect(await screen.findByText("Lập trình viên Python.")).toBeInTheDocument();
    expect(screen.getByText(/Python · 2 năm/)).toBeInTheDocument();
    expect(screen.getByText("Intern · Công ty X")).toBeInTheDocument();
    expect(screen.getByText(/Ứng viên nộp hồ sơ/)).toBeInTheDocument();
    for (const label of ["Đánh dấu đã xem", "Mời phỏng vấn", "Từ chối", "Duyệt"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("profile error does not hide the application", async () => {
    mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: jsonResponse(404, { detail: "Không tìm thấy." }),
    });
    renderAt(`/employer/applications/${APP_ID}`);
    expect(await screen.findByText("Ứng viên chưa có hồ sơ chi tiết.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tải CV" })).toBeInTheDocument();
  });

  it("approves with a note and updates status and history", async () => {
    const approved = {
      ...DETAIL,
      status: "Approved",
      history: [
        HISTORY_0,
        {
          id: "h1",
          old_status: "Pending",
          new_status: "Approved",
          changed_by: SUB,
          note: "Hẹn gặp thứ Hai.",
          changed_at: "2026-12-06T03:00:00Z",
        },
      ],
    };
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`PATCH /api/applications/${APP_ID}/status`]: approved,
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn cho ứng viên/), "  Hẹn gặp thứ Hai.  ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Duyệt" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [call] = callsTo(fetch, "PATCH", `/api/applications/${APP_ID}/status`);
    expect(call.body).toEqual({ status: "Approved", note: "Hẹn gặp thứ Hai." });
    expect(screen.getByText("Hẹn gặp thứ Hai.")).toBeInTheDocument();
    expect(screen.getByText(/không đổi trạng thái được nữa/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Từ chối" })).not.toBeInTheDocument();
  });

  it("sends null note and offers only valid transitions", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Interviewing" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`PATCH /api/applications/${APP_ID}/status`]: { ...DETAIL, status: "Rejected" },
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await screen.findByRole("button", { name: "Từ chối" });
    expect(screen.queryByRole("button", { name: "Đánh dấu đã xem" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mời phỏng vấn" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Từ chối" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Từ chối" }));
    await waitFor(() => expect(callsTo(fetch, "PATCH", `/api/applications/${APP_ID}/status`)).toHaveLength(1));
    expect(callsTo(fetch, "PATCH", `/api/applications/${APP_ID}/status`)[0].body).toEqual({
      status: "Rejected",
      note: null,
    });
  });

  it("reloads the application on 409", async () => {
    let gets = 0;
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: () => {
        gets += 1;
        return gets === 1 ? DETAIL : { ...DETAIL, status: "Rejected" };
      },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`PATCH /api/applications/${APP_ID}/status`]: jsonResponse(409, { detail: "Không thể chuyển trạng thái." }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Duyệt" }));

    expect(await screen.findByText("Không thể chuyển trạng thái.")).toBeInTheDocument();
    expect(await screen.findByText(/bị từ chối, không đổi trạng thái được nữa/)).toBeInTheDocument();
    expect(callsTo(fetch, "GET", `/api/applications/${APP_ID}`)).toHaveLength(2);
  });

  it("keeps the dialog and note open on a server error", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`PATCH /api/applications/${APP_ID}/status`]: jsonResponse(500, { detail: "Lỗi máy chủ." }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Đánh dấu đã xem" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn cho ứng viên/), "Thứ 2, 9h");
    await userEvent.click(within(dialog).getByRole("button", { name: "Đánh dấu đã xem" }));

    expect(await screen.findByText("Lỗi máy chủ.")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByLabelText(/Lời nhắn cho ứng viên/)).toHaveValue("Thứ 2, 9h");
    expect(callsTo(fetch, "GET", `/api/applications/${APP_ID}`)).toHaveLength(1);
  });

  it("shows note field errors inside the dialog", async () => {
    mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`PATCH /api/applications/${APP_ID}/status`]: jsonResponse(400, { note: ["Tối đa 1000 ký tự."] }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Đánh dấu đã xem" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn cho ứng viên/), "x");
    await userEvent.click(within(dialog).getByRole("button", { name: "Đánh dấu đã xem" }));
    expect(await within(dialog).findByText("Tối đa 1000 ký tự.")).toBeInTheDocument();
  });

  it("opens the CV via a pre-signed URL", async () => {
    const tab = { opener: "x", location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", vi.fn(() => tab));
    mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET /api/applications/${APP_ID}/cv`]: { url: "https://s3.example.com/cv.pdf", expires_in: 300 },
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Tải CV" }));
    await waitFor(() => expect(tab.location.href).toBe("https://s3.example.com/cv.pdf"));
    expect(tab.opener).toBeNull();
  });

  it("shows not found without retry", async () => {
    mockApi({ [`GET /api/applications/${APP_ID}`]: jsonResponse(404, { detail: "Không tìm thấy hồ sơ." }) });
    renderAt(`/employer/applications/${APP_ID}`);
    expect(await screen.findByText("Không tìm thấy hồ sơ.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thử lại" })).not.toBeInTheDocument();
  });
});

const INTERVIEW = {
  id: "i1",
  application_id: APP_ID,
  scheduled_at: "2099-01-05T02:00:00Z",
  duration_minutes: 60,
  mode: "Online",
  location: "https://meet.example.com/abc",
  note: null,
  status: "Proposed",
  candidate_note: null,
  created_at: "2026-12-23T03:00:00Z",
  updated_at: null,
};
const INTERVIEW_PATH = `/api/applications/${APP_ID}/interview`;

function setScheduledAt(dialog, value) {
  fireEvent.change(within(dialog).getByLabelText(/Thời gian \(giờ Việt Nam\)/), { target: { value } });
}

describe("employer interview schedule", () => {
  it("'Mời phỏng vấn' opens the schedule form and sends VN time with +07:00", async () => {
    let gets = 0;
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: () => {
        gets += 1;
        return gets === 1 ? DETAIL : { ...DETAIL, status: "Interviewing" };
      },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`POST ${INTERVIEW_PATH}`]: INTERVIEW,
    });
    renderAt(`/employer/applications/${APP_ID}`);

    expect(await screen.findByText("Chưa có lịch phỏng vấn.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mời phỏng vấn" }));
    const dialog = await screen.findByRole("dialog");
    setScheduledAt(dialog, "2099-01-05T09:00");
    await userEvent.type(within(dialog).getByLabelText(/Link họp/), "  https://meet.example.com/abc ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lịch phỏng vấn" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(callsTo(fetch, "POST", INTERVIEW_PATH)[0].body).toEqual({
      scheduled_at: "2099-01-05T09:00:00+07:00",
      duration_minutes: 60,
      mode: "Online",
      location: "https://meet.example.com/abc",
      note: null,
    });
    expect(callsTo(fetch, "PATCH", `/api/applications/${APP_ID}/status`)).toHaveLength(0);
    expect(await screen.findByText(/Thứ Hai, 05\/01\/2099 09:00 \(giờ VN\)/)).toBeInTheDocument();
    expect(screen.getByText("Chờ ứng viên xác nhận")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "https://meet.example.com/abc" })).toHaveAttribute("target", "_blank");
    await waitFor(() => expect(callsTo(fetch, "GET", `/api/applications/${APP_ID}`)).toHaveLength(2));
  });

  it("validates the form before calling the API and shows server field errors", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: DETAIL,
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`POST ${INTERVIEW_PATH}`]: jsonResponse(400, { scheduled_at: ["Thời gian phỏng vấn phải ở tương lai."] }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Mời phỏng vấn" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lịch phỏng vấn" }));
    expect(within(dialog).getByText("Chọn ngày giờ phỏng vấn.")).toBeInTheDocument();
    expect(within(dialog).getByText("Nhập link họp hoặc địa chỉ.")).toBeInTheDocument();

    setScheduledAt(dialog, "2020-01-01T09:00");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Tại văn phòng" }));
    await userEvent.type(within(dialog).getByLabelText(/Địa chỉ/), "Tầng 5, 1 Lê Duẩn");
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lịch phỏng vấn" }));
    expect(within(dialog).getByText("Thời gian phải ở tương lai.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", INTERVIEW_PATH)).toHaveLength(0);

    setScheduledAt(dialog, "2099-01-05T09:00");
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lịch phỏng vấn" }));
    expect(await within(dialog).findByText("Thời gian phỏng vấn phải ở tương lai.")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", INTERVIEW_PATH)[0].body).toMatchObject({ mode: "Onsite", location: "Tầng 5, 1 Lê Duẩn" });
  });

  it("reschedules with only the changed fields; changing mode also sends location", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Interviewing" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET ${INTERVIEW_PATH}`]: { ...INTERVIEW, status: "Declined", candidate_note: "Xin dời sang chiều." },
      [`PATCH ${INTERVIEW_PATH}`]: ({ body }) => ({ ...INTERVIEW, ...body, candidate_note: null }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    expect(await screen.findByText("Xin dời sang chiều.")).toBeInTheDocument();
    expect(screen.getByText("Ứng viên từ chối lịch")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Đổi lịch" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/Thời gian \(giờ Việt Nam\)/)).toHaveValue("2099-01-05T09:00");

    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu lịch mới" }));
    expect(await screen.findByText("Bạn chưa thay đổi thông tin nào.")).toBeInTheDocument();
    expect(callsTo(fetch, "PATCH", INTERVIEW_PATH)).toHaveLength(0);

    setScheduledAt(dialog, "2099-01-05T14:00");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Tại văn phòng" }));
    const location = within(dialog).getByLabelText(/Địa chỉ/);
    await userEvent.clear(location);
    await userEvent.type(location, "Phòng 301");
    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu lịch mới" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(callsTo(fetch, "PATCH", INTERVIEW_PATH)[0].body).toEqual({
      scheduled_at: "2099-01-05T14:00:00+07:00",
      mode: "Onsite",
      location: "Phòng 301",
    });
    expect(await screen.findByText(/05\/01\/2099 14:00/)).toBeInTheDocument();
    expect(screen.queryByText("Xin dời sang chiều.")).not.toBeInTheDocument();
    expect(screen.getByText("Đã đổi lịch, ứng viên sẽ được báo để xác nhận lại.")).toBeInTheDocument();
  });

  it("editing only the note does not claim the candidate must confirm again", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Interviewing" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET ${INTERVIEW_PATH}`]: { ...INTERVIEW, status: "Confirmed" },
      [`PATCH ${INTERVIEW_PATH}`]: ({ body }) => ({ ...INTERVIEW, ...body, status: "Confirmed" }),
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Đổi lịch" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Dặn dò ứng viên/), "Mang CCCD");
    await userEvent.click(within(dialog).getByRole("button", { name: "Lưu lịch mới" }));

    expect(await screen.findByText("Đã cập nhật ghi chú lịch phỏng vấn.")).toBeInTheDocument();
    expect(callsTo(fetch, "PATCH", INTERVIEW_PATH)[0].body).toEqual({ note: "Mang CCCD" });
    expect(screen.queryByText(/xác nhận lại/)).not.toBeInTheDocument();
  });

  it("cancels after confirmation and offers to schedule again", async () => {
    const fetch = mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Interviewing" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET ${INTERVIEW_PATH}`]: { ...INTERVIEW, status: "Confirmed" },
      [`POST ${INTERVIEW_PATH}/cancel`]: { ...INTERVIEW, status: "Cancelled" },
    });
    renderAt(`/employer/applications/${APP_ID}`);

    await userEvent.click(await screen.findByRole("button", { name: "Hủy lịch" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Hủy lịch" }));

    expect(await screen.findByText("Đã hủy")).toBeInTheDocument();
    expect(callsTo(fetch, "POST", `${INTERVIEW_PATH}/cancel`)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Đặt lịch phỏng vấn" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Đổi lịch" })).not.toBeInTheDocument();
  });

  it("hides schedule actions once the application is closed", async () => {
    mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Approved" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET ${INTERVIEW_PATH}`]: { ...INTERVIEW, status: "Confirmed" },
    });
    renderAt(`/employer/applications/${APP_ID}`);

    expect(await screen.findByText("Ứng viên đã xác nhận")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Đổi lịch" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hủy lịch" })).not.toBeInTheDocument();
  });

  it("does not show a pending schedule as awaiting the candidate once closed", async () => {
    mockApi({
      [`GET /api/applications/${APP_ID}`]: { ...DETAIL, status: "Rejected" },
      [`GET /api/users/${CANDIDATE}/candidate-profile`]: PROFILE,
      [`GET ${INTERVIEW_PATH}`]: INTERVIEW,
    });
    renderAt(`/employer/applications/${APP_ID}`);

    expect(await screen.findByText("Hồ sơ đã có kết quả")).toBeInTheDocument();
    expect(screen.queryByText("Chờ ứng viên xác nhận")).not.toBeInTheDocument();
  });
});
