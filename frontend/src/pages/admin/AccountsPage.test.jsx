import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { expect, it, vi } from "vitest";
import { apiGet, apiPatch } from "../../api/client.js";
import AccountsPage from "./AccountsPage.jsx";

vi.mock("../../api/client.js", () => ({ apiGet: vi.fn(), apiPatch: vi.fn() }));

function Location() {
  return <output data-testid="query">{useLocation().search}</output>;
}

function openPage(url = "/admin/accounts") {
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[url]}>
        <AccountsPage />
        <Location />
      </MemoryRouter>
    </MantineProvider>,
  );
  return userEvent.setup();
}

it("shows loading, retries a failed list and renders the empty state", async () => {
  apiGet.mockRejectedValueOnce(new Error("Mất kết nối")).mockResolvedValueOnce({ count: 0, results: [] });
  const user = openPage();
  expect(screen.getByLabelText("Đang tải")).toBeInTheDocument();
  await user.click(await screen.findByText("Thử lại"));
  expect(await screen.findByText("Chưa có tài khoản")).toBeInTheDocument();
});

it("restores filters from the URL and resets pagination when filters change", async () => {
  apiGet.mockResolvedValue({ count: 0, results: [] });
  const user = openPage("/admin/accounts?page=3&q=An&role=admin&is_active=false");
  expect(await screen.findByText("Không tìm thấy tài khoản phù hợp")).toBeInTheDocument();
  expect(apiGet).toHaveBeenLastCalledWith("/api/users/accounts", expect.objectContaining({
    query: { page: 3, q: "An", role: "admin", is_active: "false" },
  }));
  const input = screen.getByLabelText("Tìm theo email");
  expect(input).toHaveValue("An");
  await user.selectOptions(screen.getByLabelText("Vai trò"), "candidate");
  expect(screen.getByTestId("query").textContent).toBe("?q=An&role=candidate&is_active=false");
  await user.selectOptions(screen.getByLabelText("Trạng thái"), "true");
  await user.clear(input);
  await user.type(input, " Lan {Enter}");
  expect(screen.getByTestId("query").textContent).toBe("?q=Lan&role=candidate&is_active=true");
  await user.click(screen.getByText("Xóa bộ lọc"));
  expect(screen.getByTestId("query").textContent).toBe("");
});

it("requires a reason, preserves status on failure, then locks and unlocks without reloading", async () => {
  const account = { id: "1", role: "candidate", email: "test@example.com", is_active: true };
  apiGet.mockResolvedValueOnce({ count: 2, results: [account, { ...account, role: "admin", id: "2" }] });
  apiPatch.mockRejectedValueOnce(new Error("Không thể khóa"))
    .mockResolvedValueOnce({ is_active: false, lock_reason: "Spam" })
    .mockResolvedValueOnce({ is_active: true, lock_reason: null });
  const user = openPage();
  const table = within(await screen.findByRole("table"));
  await user.click(table.getByText("Khóa"));
  const reason = await screen.findByLabelText(/Lý do khóa/);
  expect(screen.getByText(/tối đa 15 phút/)).toBeInTheDocument();
  await user.type(reason, "  ");
  expect(screen.getByText("Xác nhận").closest("button")).toBeDisabled();
  await user.type(reason, "Spam ");
  await user.click(screen.getByText("Xác nhận"));
  expect(await screen.findByText("Không thể khóa")).toBeInTheDocument();
  expect(table.queryByText("Đã khóa")).not.toBeInTheDocument();
  await user.click(screen.getByText("Xác nhận"));
  expect(await table.findByText("Đã khóa")).toBeInTheDocument();
  expect(apiPatch).toHaveBeenCalledWith("/api/users/1/lock", { reason: "Spam" });
  await user.click(screen.getByText("Mở khóa"));
  await user.click(await screen.findByText("Xác nhận"));
  expect(await screen.findByText("Khóa")).toBeInTheDocument();
  expect(apiPatch).toHaveBeenLastCalledWith("/api/users/1/unlock", {});
  expect(table.queryByText("Đã khóa")).not.toBeInTheDocument();
});
