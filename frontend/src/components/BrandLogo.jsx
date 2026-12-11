import { Text } from "@mantine/core";

export const BRAND_NAME = "JobStream";
// Màu chữ "Stream" theo logo (xanh ngọc), "Job" dùng peacock đậm.
const STREAM_COLOR = "#10a899";

/** Biểu tượng JobStream (public/logo.png, nền trong suốt). Trang trí: tên web đã có ở chữ bên cạnh. */
export function BrandMark({ size = 28 }) {
  return <img src="/logo.png" alt="" width={size} height={size} style={{ display: "block", flexShrink: 0 }} />;
}

/** Chữ "JobStream" hai màu như logo; `inverted` cho nền tối (footer). */
export function BrandWordmark({ inverted = false, ...props }) {
  return (
    <Text component="span" fw={700} {...props}>
      <Text span inherit c={inverted ? "white" : "peacock.9"}>
        Job
      </Text>
      <Text span inherit c={inverted ? "#7fe0d3" : STREAM_COLOR}>
        Stream
      </Text>
    </Text>
  );
}
