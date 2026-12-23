import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { apiGet, apiPatch } from "../../api/client.js";
import AccountsPage from "./AccountsPage.jsx";

vi.mock("../../api/client.js", () => ({ apiGet: vi.fn(), apiPatch: vi.fn() }));

function openPage() {
  render(<MantineProvider><AccountsPage /></MantineProvider>);
  return userEvent.setup();
}

it("shows loading, retries a failed list and renders the empty state", async () => {
  apiGet.mockRejectedValueOnce(new Error("Mất kết nối")).mockResolvedValueOnce({ count: 0, results: [] });
  const user = openPage();
  expect(screen.getByLabelText("Đang tải")).toBeInTheDocument();
  await user.click(await screen.findByText("Thử lại"));
  expect(await screen.findByText("Chưa có tài khoản")).toBeInTheDocument();
});

it("requires a reason, preserves status on failure, then locks and unlocks without reloading", async () => {
  const account = { id: "1", role: "candidate", email: "test@example.com", is_active: true };
  apiGet.mockResolvedValueOnce({ count: 2, results: [account, { ...account, role: "admin", id: "2" }] });
  apiPatch.mockRejectedValueOnce(new Error("Không thể khóa"))
    .mockResolvedValueOnce({ is_active: false, lock_reason: "Spam" })
    .mockResolvedValueOnce({ is_active: true, lock_reason: null });
  const user = openPage();
  await user.click(await screen.findByText("Khóa"));
  const reason = await screen.findByLabelText(/Lý do khóa/);
  await user.type(reason, "  ");
  expect(screen.getByText("Xác nhận").closest("button")).toBeDisabled();
  await user.type(reason, "Spam ");
  await user.click(screen.getByText("Xác nhận"));
  expect(await screen.findByText("Không thể khóa")).toBeInTheDocument();
  expect(screen.queryByText("Đã khóa")).not.toBeInTheDocument();
  await user.click(screen.getByText("Xác nhận"));
  expect(await screen.findByText("Đã khóa")).toBeInTheDocument();
  expect(apiPatch).toHaveBeenCalledWith("/api/users/1/lock", { reason: "Spam" });
  await user.click(screen.getByText("Mở khóa"));
  await user.click(await screen.findByText("Xác nhận"));
  expect(await screen.findByText("Khóa")).toBeInTheDocument();
  expect(apiPatch).toHaveBeenLastCalledWith("/api/users/1/unlock", {});
  expect(screen.queryByText("Đã khóa")).not.toBeInTheDocument();
});
