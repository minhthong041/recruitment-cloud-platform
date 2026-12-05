import { createTheme } from "@mantine/core";

const fontFamily = "Be Vietnam Pro, system-ui, sans-serif";

// Theme chung của cả app: mọi trang lấy màu, font, bo góc từ đây, không viết mã màu trực tiếp.
export const theme = createTheme({
  primaryColor: "indigo",
  defaultRadius: "md",
  fontFamily,
  headings: { fontFamily, fontWeight: "700" },
  components: {
    Container: { defaultProps: { size: "lg" } },
  },
});
