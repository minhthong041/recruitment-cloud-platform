import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { theme } from "../theme.js";
import { Pill } from "./JobFilters.jsx";

describe("Pill", () => {
  // Menu/Popover của Mantine cần ref của nút để đặt khung xổ ngay dưới nút (React 18 không tự chuyển ref).
  it("forwards its ref to the button", () => {
    const ref = createRef();
    render(
      <MantineProvider theme={theme}>
        <Pill ref={ref} label="Hình thức" />
      </MantineProvider>,
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });
});
