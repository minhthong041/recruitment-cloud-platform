import { ActionIcon, Box, Button, Group, Paper, Text, Textarea, Tooltip } from "@mantine/core";
import { IconBold, IconEye, IconHeading, IconItalic, IconList, IconListNumbers, IconPencil } from "@tabler/icons-react";
import { useLayoutEffect, useRef, useState } from "react";
import { continueList, toggleInline, toggleLines } from "../utils/markdown.js";
import { RichText } from "./RichText.jsx";

const bold = (value, start, end) => toggleInline(value, start, end, "**");
const italic = (value, start, end) => toggleInline(value, start, end, "_");
const lines = (kind) => (value, start, end) => toggleLines(value, start, end, kind);

const TOOLS = [
  { label: "Đậm", hint: "Đậm (Ctrl+B)", icon: IconBold, edit: bold },
  { label: "Nghiêng", hint: "Nghiêng (Ctrl+I)", icon: IconItalic, edit: italic },
  { label: "Đề mục", icon: IconHeading, edit: lines("heading") },
  { label: "Gạch đầu dòng", icon: IconList, edit: lines("bullet") },
  { label: "Danh sách số", icon: IconListNumbers, edit: lines("number") },
];
const SHORTCUTS = { b: bold, i: italic };

/**
 * Textarea có thanh định dạng và xem trước; giá trị là Markdown (hiển thị lại bằng `RichText`).
 * Dùng như Textarea của Mantine: `value`, `onChange`, `label`, `error`... (`form.getInputProps(...)`).
 */
export function RichTextarea({ value, onChange, ...props }) {
  const ref = useRef(null);
  const selection = useRef(null);
  const [preview, setPreview] = useState(false);

  // Nội dung đổi qua state nên phải chờ React cập nhật ô nhập rồi mới đặt lại vùng chọn.
  useLayoutEffect(() => {
    if (!selection.current) return;
    ref.current.setSelectionRange(...selection.current);
    selection.current = null;
  }, [value]);

  function apply(edit) {
    const input = ref.current;
    const change = edit(value, input.selectionStart, input.selectionEnd);
    if (!change) return false;
    input.focus();
    // Nội dung không đổi (ví dụ bấm "Đề mục" trên các dòng trống) thì React không chạy lại effect ở trên: vùng chọn đã lưu
    // sẽ được đặt ở lần gõ sau và ký tự gõ tiếp ghi đè lên nó. Đặt vùng chọn ngay, không lưu lại.
    if (change.text === value.slice(change.from, change.to)) {
      input.setSelectionRange(change.start, change.end);
      return true;
    }
    input.setSelectionRange(change.from, change.to);
    selection.current = [change.start, change.end];
    // insertText giữ được Ctrl+Z của trình duyệt; nơi không hỗ trợ thì đổi giá trị trực tiếp.
    if (!document.execCommand?.("insertText", false, change.text)) {
      onChange(value.slice(0, change.from) + change.text + value.slice(change.to));
    }
    return true;
  }

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    let edit = null;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) edit = SHORTCUTS[event.key.toLowerCase()];
    else if (event.key === "Enter" && !event.shiftKey) edit = continueList;
    if (edit && apply(edit)) event.preventDefault();
  }

  const toolbar = (
    <Group gap={4} mb={4} role="toolbar" aria-label="Định dạng văn bản">
      {TOOLS.map(({ label, hint, icon: Icon, edit }) => (
        <Tooltip key={label} label={hint ?? label}>
          <ActionIcon variant="subtle" color="gray" aria-label={label} disabled={preview} onClick={() => apply(edit)}>
            <Icon size={18} />
          </ActionIcon>
        </Tooltip>
      ))}
      <Button
        variant="subtle"
        size="compact-sm"
        ml="auto"
        leftSection={preview ? <IconPencil size={16} /> : <IconEye size={16} />}
        onClick={() => setPreview(!preview)}
      >
        {preview ? "Sửa tiếp" : "Xem trước"}
      </Button>
    </Group>
  );

  return (
    <Textarea
      ref={ref}
      value={value}
      onChange={onChange}
      onKeyDown={handleKeyDown}
      autosize
      inputContainer={(input) => (
        <>
          {toolbar}
          {preview && (
            <Paper withBorder p="sm">
              {value.trim() ? <RichText size="sm">{value}</RichText> : <Text size="sm" c="dimmed">Chưa có nội dung.</Text>}
            </Paper>
          )}
          <Box display={preview ? "none" : undefined}>{input}</Box>
        </>
      )}
      {...props}
    />
  );
}
