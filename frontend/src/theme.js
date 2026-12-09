import { createTheme } from "@mantine/core";

const fontFamily = "Be Vietnam Pro, system-ui, sans-serif";

// Theme chung của cả app: mọi trang lấy màu, font, bo góc từ đây, không viết mã màu trực tiếp.
// Xanh công (Peacock): màu chính của cả web. Lương dùng `orange` có sẵn (xem SalaryText).
const peacock = [
  "#e7f6f9",
  "#cdeaf0",
  "#9fd5e1",
  "#6dbfd1",
  "#46acc3",
  "#2d9fb9",
  "#1a92ae",
  "#0e7c93",
  "#056e84",
  "#005f73",
];

export const theme = createTheme({
  colors: { peacock },
  primaryColor: "peacock",
  primaryShade: 7,
  defaultRadius: "md",
  fontFamily,
  headings: { fontFamily, fontWeight: "700" },
  components: {
    Container: { defaultProps: { size: "lg" } },
  },
});
