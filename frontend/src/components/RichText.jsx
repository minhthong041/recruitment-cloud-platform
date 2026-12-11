import { Anchor, Text, Title } from "@mantine/core";
import Markdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import classes from "./RichText.module.css";

const heading = (order) =>
  function Heading({ children }) {
    return <Title order={order}>{children}</Title>;
  };

// Tiêu đề mục trên trang là h4, nên tiêu đề người dùng nhập bắt đầu từ h5.
const COMPONENTS = {
  h1: heading(5),
  h2: heading(5),
  h3: heading(5),
  h4: heading(6),
  h5: heading(6),
  h6: heading(6),
  // Link không an toàn bị react-markdown đổi thành href rỗng: chỉ hiện chữ, nếu không bấm vào sẽ mở lại chính trang này.
  a: ({ href, children }) =>
    href ? (
      <Anchor href={href} target="_blank" rel="noopener noreferrer nofollow" inherit>
        {children}
      </Anchor>
    ) : (
      children
    ),
};
const PLUGINS = [remarkBreaks];
// Không tải ảnh từ địa chỉ bên ngoài do người dùng nhập.
const DISALLOWED = ["img"];

/**
 * Hiển thị văn bản Markdown do người dùng nhập (mô tả tin, giới thiệu công ty, hồ sơ). Văn bản thuần cũ vẫn giữ
 * xuống dòng. HTML trong nội dung hiện thành chữ, không chạy; react-markdown bỏ link `javascript:`.
 */
export function RichText({ children, size, ...props }) {
  return (
    <Text component="div" size={size} className={classes.root} {...props}>
      <Markdown remarkPlugins={PLUGINS} components={COMPONENTS} disallowedElements={DISALLOWED}>
        {children}
      </Markdown>
    </Text>
  );
}
