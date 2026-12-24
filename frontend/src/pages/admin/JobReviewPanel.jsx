import { Alert, Anchor, Badge, Button, Group, Text, Textarea, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { apiPost } from "../../api/client.js";
import { RichText } from "../../components/RichText.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { formatDate } from "../../utils/format.js";
import { daysUntilDeadline, EMPLOYMENT_TYPE_LABELS, WORK_MODEL_LABELS } from "../../utils/jobs.js";
import { formatSalary } from "../../utils/salary.js";
import classes from "./JobModerationPage.module.css";

// Hai thao tác bắt buộc có lý do; nhà tuyển dụng đọc được lý do này.
const REASON_ACTIONS = {
  reject: {
    open: "Từ chối",
    label: "Lý do từ chối",
    confirm: "Xác nhận từ chối",
    done: "Đã từ chối",
    missing: "Vui lòng nhập lý do từ chối.",
    note: "Tin trở về nháp. Nhà tuyển dụng sẽ thấy lý do để sửa rồi gửi lại.",
  },
  remove: {
    open: "Gỡ tin",
    label: "Lý do gỡ",
    confirm: "Xác nhận gỡ",
    done: "Đã gỡ",
    missing: "Vui lòng nhập lý do gỡ tin.",
    note: "Nhà tuyển dụng sẽ thấy lý do gỡ và không thể mở lại tin. Hồ sơ đã nộp vẫn được giữ.",
  },
};

// Tin đã đổi so với bản đang hiện (admin khác xử lý hoặc chủ tin sửa): job-service trả 404 (không còn ở trạng thái thao tác được)
// hoặc 400 kèm `detail` ("Tin không còn chờ duyệt.", "Tin vừa được nhà tuyển dụng sửa."...).
// Lỗi theo trường (ví dụ `reason`) là lỗi nhập liệu, không phải dữ liệu cũ.
function isStale(err) {
  return err?.status === 404 || (err?.status === 400 && err.body?.detail != null);
}

function JobFacts({ job }) {
  const expired = daysUntilDeadline(job.deadline) < 0;
  const facts = [
    ["Mức lương", formatSalary(job)],
    ["Hình thức", EMPLOYMENT_TYPE_LABELS[job.employment_type] ?? job.employment_type],
    ["Nơi làm việc", WORK_MODEL_LABELS[job.work_model] ?? job.work_model],
    ["Tỉnh, thành", job.province?.name],
    ["Hạn nộp", job.deadline ? formatDate(job.deadline) : "Không đặt hạn"],
    ["Ngày tạo", formatDate(job.created_at)],
  ];
  return (
    <dl className={classes.facts}>
      {facts.filter(([, value]) => value).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value}
            {label === "Hạn nộp" && expired && <Text span inherit c="red.8"> (đã hết hạn)</Text>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Content({ title, children }) {
  return (
    <section>
      <Title order={4} size="md" mb={6}>{title}</Title>
      {children ? <RichText>{children}</RichText> : <Text c="dimmed" size="sm">Nhà tuyển dụng chưa nhập phần này.</Text>}
    </section>
  );
}

/**
 * Nội dung một tin và các thao tác của admin. Gọi `onDone(tin mới, "Đã duyệt")` khi xong,
 * `onStale(tin, lỗi)` khi API báo tin đã đổi. Dùng `key={job.id}` để đổi tin thì xóa lý do đang nhập.
 */
export function JobReviewPanel({ job, focus, onBack, onDone, onStale }) {
  const [asking, setAsking] = useState(null);
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  // { text, status }: lỗi chỉ còn đúng khi tin vẫn ở trạng thái lúc gửi.
  const [error, setError] = useState(null);
  const titleRef = useRef(null);

  useEffect(() => {
    if (focus) titleRef.current?.focus();
    // Chỉ chạy lúc mở tin: đưa trình đọc màn hình và bàn phím tới tin mới.
  }, []);

  async function send(action, body, done) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await apiPost(`/api/jobs/${job.id}/${action}`, body);
      setAsking(null);
      setReason("");
      setBusy(false);
      onDone(updated, done);
    } catch (err) {
      setError({ text: err.message || "Không thể cập nhật tin. Vui lòng thử lại.", status: job.status });
      setBusy(false);
      if (isStale(err)) onStale(job, err.message);
    }
  }

  // updated_at của bản đang xem: tin bị sửa trong lúc đọc thì API từ chối.
  const approve = () => send("approve", { updated_at: job.updated_at }, "Đã duyệt và đăng");

  function submitReason(event) {
    event.preventDefault();
    if (!reason.trim()) {
      setInvalid(true);
      return;
    }
    const body = { ...(asking === "reject" && { updated_at: job.updated_at }), reason: reason.trim() };
    send(asking, body, REASON_ACTIONS[asking].done);
  }

  function ask(action) {
    setAsking(action);
    setInvalid(false);
    setError(null);
  }

  const pending = job.status === "Pending";
  const published = ["Open", "Closed"].includes(job.status);
  // Tin đổi trạng thái trong lúc đang nhập lý do thì thao tác cũ không còn hợp lệ.
  const form = ((asking === "reject" && pending) || (asking === "remove" && published)) && REASON_ACTIONS[asking];

  return (
    <article className={classes.panel} aria-label={job.title}>
      <div className={classes.reading}>
        <Button variant="subtle" size="compact-md" leftSection={<IconArrowLeft size={18} />} className={classes.back} onClick={onBack}>
          Về danh sách
        </Button>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Title order={3} ref={titleRef} tabIndex={-1} className={classes.panelTitle}>{job.title}</Title>
          <div className={classes.noShrink}><StatusBadge job status={job.status} /></div>
        </Group>
        <Group gap="md" mt={4}>
          {job.employer_id
            ? <Anchor component={Link} to={`/companies/${job.employer_id}`}>{job.company_name}</Anchor>
            : <Text>{job.company_name}</Text>}
          {published && <Anchor component={Link} to={`/jobs/${job.id}`}>Xem trang tin</Anchor>}
        </Group>

        {job.status === "Removed" && job.removed_reason && (
          <Alert role="note" color="red" title={`Đã gỡ ${formatDate(job.removed_at)}`.trim()} mt="md">{job.removed_reason}</Alert>
        )}
        {job.status === "Draft" && job.rejection_reason && (
          <Alert role="note" color="orange" title="Đã từ chối, chờ nhà tuyển dụng sửa" mt="md">{job.rejection_reason}</Alert>
        )}

        <JobFacts job={job} />
        <div className={classes.contents}>
          <Content title="Mô tả công việc">{job.description}</Content>
          <Content title="Yêu cầu">{job.requirements}</Content>
          {job.skills?.length > 0 && (
            <section>
              <Title order={4} size="md" mb={6}>Kỹ năng</Title>
              <Group gap="xs">
                {job.skills.map((skill) => <Badge key={skill.id} variant="light" color="gray" tt="none">{skill.name}</Badge>)}
              </Group>
            </section>
          )}
        </div>
      </div>

      {(pending || published) && (
        <div className={classes.actions}>
          {error?.status === job.status && <Alert color="red" role="alert" mb="sm">{error.text}</Alert>}
          {form ? (
            <form noValidate onSubmit={submitReason}>
              <Textarea required autoFocus label={form.label} description={form.note} maxLength={1000} autosize minRows={2} maxRows={6}
                value={reason} disabled={busy} error={invalid && form.missing}
                onChange={(event) => {
                  setReason(event.currentTarget.value);
                  setInvalid(false);
                }} />
              <Group justify="flex-end" mt="sm">
                <Button variant="default" disabled={busy} onClick={() => ask(null)}>Hủy</Button>
                <Button type="submit" color="red" loading={busy}>{form.confirm}</Button>
              </Group>
            </form>
          ) : (
            <Group justify="flex-end">
              <Button color="red" variant="light" disabled={busy} onClick={() => ask(pending ? "reject" : "remove")}>
                {REASON_ACTIONS[pending ? "reject" : "remove"].open}
              </Button>
              {pending && <Button loading={busy} onClick={approve}>Duyệt và đăng</Button>}
            </Group>
          )}
        </div>
      )}
    </article>
  );
}
