import { Title } from "@mantine/core";

/** Tiêu đề mục có vạch màu chính bên trái (trang chi tiết việc, trang công ty). */
export function SectionTitle({ children, order = 4, ...props }) {
  return (
    <Title
      order={order}
      mb="sm"
      pl="sm"
      style={{ borderLeft: "4px solid var(--mantine-primary-color-filled)", lineHeight: 1.3 }}
      {...props}
    >
      {children}
    </Title>
  );
}
