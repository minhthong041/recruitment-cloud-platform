/**
 * Thao tác Markdown trên ô nhập. Mỗi hàm nhận nội dung và vùng chọn, trả về đoạn cần thay:
 * `{ from, to, text, start, end }` — thay `value[from, to)` bằng `text`, rồi chọn lại `[start, end)`.
 */
const LINE_PREFIX = /^(\s*)(#{1,6} |[-*+] |\d+[.)] )/;
const LIST_ITEM = /^(\s*)([-*+]|(\d+)([.)])) (.*)$/;
const IS_KIND = {
  heading: /^\s*#{1,6} /,
  bullet: /^\s*[-*+] /,
  number: /^\s*\d+[.)] /,
};
const PLACEHOLDER = "văn bản";

const lineStart = (value, pos) => value.lastIndexOf("\n", pos - 1) + 1;
function lineEnd(value, pos) {
  const index = value.indexOf("\n", pos);
  return index === -1 ? value.length : index;
}

/** Bọc phần chữ của một dòng, chừa dấu đầu dòng và khoảng trắng (`- a ` → `- **a** `): Markdown không nhận `** a**`. */
function wrapLine(line, marker) {
  const prefix = line.match(LINE_PREFIX)?.[0] ?? line.match(/^\s*/)[0];
  const rest = line.slice(prefix.length);
  const body = rest.trimEnd();
  return body ? prefix + marker + body + marker + rest.slice(body.length) : line;
}

/** Bật/tắt đậm (`**`) hoặc nghiêng (`_`) cho vùng chọn. */
export function toggleInline(value, start, end, marker) {
  const selected = value.slice(start, end);
  const size = marker.length;

  if (!selected.trim()) {
    const from = start;
    const text = marker + PLACEHOLDER + marker;
    return { from, to: start, text, start: from + size, end: from + size + PLACEHOLDER.length };
  }
  // Dấu nằm ngay ngoài vùng chọn (vừa bấm nút xong) hoặc nằm trong vùng chọn: bỏ dấu.
  if (value.slice(start - size, start) === marker && value.slice(end, end + size) === marker) {
    return { from: start - size, to: end + size, text: selected, start: start - size, end: end - size };
  }
  if (selected.length > 2 * size && selected.startsWith(marker) && selected.endsWith(marker) && !selected.includes("\n")) {
    const text = selected.slice(size, -size);
    return { from: start, to: end, text, start, end: start + text.length };
  }
  if (selected.includes("\n")) {
    const text = selected
      .split("\n")
      .map((line) => wrapLine(line, marker))
      .join("\n");
    return { from: start, to: end, text, start, end: start + text.length };
  }
  const text = wrapLine(selected, marker);
  const inner = start + text.indexOf(marker) + size;
  return { from: start, to: end, text, start: inner, end: start + text.lastIndexOf(marker) };
}

/** Bật/tắt tiêu đề, gạch đầu dòng hoặc danh sách số cho mọi dòng chạm vùng chọn. */
export function toggleLines(value, start, end, kind) {
  const from = lineStart(value, start);
  // Vùng chọn kết thúc ở đầu dòng sau thì không tính dòng đó.
  const to = lineEnd(value, end > start && value[end - 1] === "\n" ? end - 1 : end);
  const lines = value.slice(from, to).split("\n");
  const filled = lines.filter((line) => line.trim());
  const remove = filled.length > 0 && filled.every((line) => IS_KIND[kind].test(line));

  let count = 0;
  const next = lines.map((line) => {
    if (!line.trim() && lines.length > 1) return line;
    const plain = line.replace(LINE_PREFIX, "$1");
    if (remove) return plain;
    count += 1;
    return { heading: "### ", bullet: "- ", number: `${count}. ` }[kind] + plain.trimStart();
  });
  const text = next.join("\n");
  // Một dòng: đặt con trỏ cuối dòng để gõ tiếp; nhiều dòng: giữ vùng chọn để bấm thêm nút khác.
  return { from, to, text, start: lines.length > 1 ? from : from + text.length, end: from + text.length };
}

/** Enter trong danh sách: thêm mục mới; ở mục trống thì thoát danh sách. Không ở trong danh sách → null. */
export function continueList(value, start, end) {
  if (start !== end) return null;
  const from = lineStart(value, start);
  const match = value.slice(from, lineEnd(value, start)).match(LIST_ITEM);
  if (!match) return null;
  const [line, indent, bullet, number, delimiter, body] = match;
  if (start < from + line.length - body.length) return null;

  if (!body.trim()) {
    // Cần một dòng trống sau danh sách, nếu không đoạn gõ tiếp bị tính vào mục cuối.
    return { from, to: from + line.length, text: "\n", start: from + 1, end: from + 1 };
  }
  const text = `\n${indent}${number ? Number(number) + 1 + delimiter : bullet} `;
  return { from: start, to: start, text, start: start + text.length, end: start + text.length };
}
