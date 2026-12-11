import { MantineProvider } from "@mantine/core";
import { useForm } from "@mantine/form";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { theme } from "../theme.js";
import { RichText } from "./RichText.jsx";
import { RichTextarea } from "./RichTextarea.jsx";

const show = (ui) => render(<MantineProvider theme={theme}>{ui}</MantineProvider>);

describe("RichText", () => {
  it("renders formatting", () => {
    show(<RichText>{"### Quyền lợi\n- **Lương** tốt\n- _Linh hoạt_"}</RichText>);
    expect(screen.getByRole("heading", { name: "Quyền lợi" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Lương").tagName).toBe("STRONG");
    expect(screen.getByText("Linh hoạt").tagName).toBe("EM");
  });

  it("keeps line breaks of plain text", () => {
    const { container } = show(<RichText>{"Dòng 1\nDòng 2\n\nĐoạn 2"}</RichText>);
    expect(container.querySelectorAll("br")).toHaveLength(1);
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });

  it("does not run HTML, unsafe links or remote images", () => {
    const { container } = show(
      <RichText>{'<img src=x onerror="alert(1)">\n\n[bấm](javascript:alert(1)) ![ảnh](https://evil.test/a.png)'}</RichText>,
    );
    expect(container.querySelector("img, script")).toBeNull();
    expect(container).toHaveTextContent("bấm");
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("RichTextarea", () => {
  function Form() {
    const form = useForm({ initialValues: { text: "" } });
    return (
      <>
        <RichTextarea label="Mô tả" {...form.getInputProps("text")} />
        <output>{form.values.text}</output>
      </>
    );
  }

  it("formats through the toolbar, shortcuts and Enter, then previews", async () => {
    const user = userEvent.setup();
    show(<Form />);
    const input = screen.getByLabelText("Mô tả");

    await user.type(input, "Lương tốt");
    input.setSelectionRange(0, 5);
    await user.click(screen.getByRole("button", { name: "Đậm" }));
    expect(input).toHaveValue("**Lương** tốt");
    expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe("Lương");
    await user.keyboard("{Control>}b{/Control}");
    expect(input).toHaveValue("Lương tốt");

    await user.click(screen.getByRole("button", { name: "Gạch đầu dòng" }));
    await user.keyboard("{Enter}Nghỉ phép");
    expect(input).toHaveValue("- Lương tốt\n- Nghỉ phép");
    expect(screen.getByRole("status").textContent).toBe("- Lương tốt\n- Nghỉ phép");

    await user.click(screen.getByRole("button", { name: "Xem trước" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Đậm" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Sửa tiếp" }));
    expect(input).toBeVisible();
  });

  it("does not overwrite text typed after a button that changed nothing", async () => {
    const user = userEvent.setup();
    show(<Form />);
    const input = screen.getByLabelText("Mô tả");

    await user.type(input, "a{Enter}{Enter}{Enter}b");
    input.setSelectionRange(2, 4);
    await user.click(screen.getByRole("button", { name: "Đề mục" }));
    expect(input).toHaveValue("a\n\n\nb");
    input.setSelectionRange(5, 5);
    await user.keyboard("cd");
    expect(input).toHaveValue("a\n\n\nbcd");
  });

  describe("when the browser supports execCommand", () => {
    afterEach(() => {
      delete document.execCommand;
    });

    // jsdom không có execCommand nên các test khác chỉ đi nhánh dự phòng; trình duyệt thật đi nhánh này.
    it("edits through insertText, keeping the selection", async () => {
      document.execCommand = vi.fn((command, _ui, text) => {
        const input = document.activeElement;
        const next = input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd);
        fireEvent.change(input, { target: { value: next } });
        return true;
      });
      const user = userEvent.setup();
      show(<Form />);
      const input = screen.getByLabelText("Mô tả");

      await user.type(input, "Lương tốt");
      input.setSelectionRange(0, 5);
      await user.click(screen.getByRole("button", { name: "Đậm" }));

      expect(document.execCommand).toHaveBeenCalledWith("insertText", false, "**Lương**");
      expect(input).toHaveValue("**Lương** tốt");
      expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe("Lương");
      expect(screen.getByRole("status").textContent).toBe("**Lương** tốt");
    });
  });
});
