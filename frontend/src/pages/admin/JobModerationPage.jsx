import { Alert, Anchor, Button, Group, Modal, NativeSelect, Pagination, Stack, Table, Text, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { apiGet, apiPost } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { RichText } from "../../components/RichText.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { formatDate } from "../../utils/format.js";
import { EMPLOYMENT_TYPE_LABELS, WORK_MODEL_LABELS } from "../../utils/jobs.js";
import { formatSalary } from "../../utils/salary.js";

const PAGE_SIZE = 20;
const LIST = "/api/jobs/admin";

// Tin đã đổi so với bản đang hiện (admin khác xử lý hoặc chủ tin sửa): job-service trả 404 (không còn ở trạng thái thao tác được)
// hoặc 400 kèm `detail` ("Tin không còn chờ duyệt.", "Tin vừa được nhà tuyển dụng sửa."...).
// Lỗi theo trường (ví dụ `reason`) là lỗi nhập liệu, không phải dữ liệu cũ.
function isStale(err) {
  return err?.status === 404 || (err?.status === 400 && err.body?.detail != null);
}
const filters = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "Pending", label: "Chờ duyệt" },
  { value: "Open", label: "Đang tuyển" },
  { value: "Closed", label: "Đã đóng" },
  { value: "Draft", label: "Nháp" },
  { value: "Removed", label: "Đã gỡ" },
];

function ReviewJob({ job, onClose, onReviewed, onStale }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function decide(action) {
    if (busy) return;
    if (action === "reject" && !reason.trim()) {
      setError("Vui lòng nhập lý do từ chối.");
      return;
    }
    setBusy(action);
    setError("");
    try {
      // updated_at của bản đang xem: tin bị sửa trong lúc đọc thì API từ chối.
      const body = { updated_at: job.updated_at, ...(action === "reject" && { reason: reason.trim() }) };
      const updated = await apiPost(`/api/jobs/${job.id}/${action}`, body);
      onReviewed(updated, action === "approve" ? "Đã duyệt" : "Đã trả về nháp");
    } catch (err) {
      setError(err.message || "Không thể xét duyệt tin.");
      setBusy("");
      if (isStale(err)) onStale(job, err.message);
    }
  }

  return (
    <Modal opened size="lg" title="Xét duyệt tin" onClose={() => !busy && onClose()}>
      <Stack style={{ overflowWrap: "anywhere" }}>
        <Text fw={700}>{job.title} · {job.company_name}</Text>
        <Text size="sm">
          {[
            job.province?.name,
            WORK_MODEL_LABELS[job.work_model] ?? job.work_model,
            EMPLOYMENT_TYPE_LABELS[job.employment_type] ?? job.employment_type,
          ].filter(Boolean).join(" · ")}
        </Text>
        <Text size="sm">Hạn nộp: {job.deadline ? formatDate(job.deadline) : "Không giới hạn"}</Text>
        <Text size="sm">Lương: {formatSalary(job)}</Text>
        <Text size="sm">Kỹ năng: {job.skills?.map((skill) => skill.name).join(", ") || "Chưa nêu"}</Text>
        <Text fw={600}>Mô tả công việc</Text>
        <RichText>{job.description}</RichText>
        <Text fw={600}>Yêu cầu</Text>
        <RichText>{job.requirements}</RichText>
        <Textarea label="Lý do từ chối" description="Bắt buộc khi trả tin về nháp. Nhà tuyển dụng sẽ thấy lý do này."
          maxLength={1000} value={reason} disabled={!!busy} onChange={(event) => setReason(event.currentTarget.value)} />
        {error && <Alert color="red" role="alert">{error}</Alert>}
        <Group justify="end">
          <Button variant="default" disabled={!!busy} onClick={onClose}>Hủy</Button>
          <Button color="red" variant="light" loading={busy === "reject"} disabled={!!busy} onClick={() => decide("reject")}>Từ chối</Button>
          <Button loading={busy === "approve"} disabled={!!busy} onClick={() => decide("approve")}>Duyệt và đăng</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function RemoveJob({ job, onClose, onRemoved, onStale }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [invalid, setInvalid] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (!reason.trim()) {
      setInvalid(true);
      return;
    }
    setSaving(true);
    setFailure("");
    try {
      const updated = await apiPost(`/api/jobs/${job.id}/remove`, { reason: reason.trim() });
      onRemoved(updated);
    } catch (err) {
      setFailure(err.message || "Không thể gỡ tin. Vui lòng thử lại.");
      setSaving(false);
      if (isStale(err)) onStale(job, err.message);
    }
  }

  return (
    <Modal opened title="Gỡ tin tuyển dụng" onClose={() => !saving && onClose()}>
      <form noValidate onSubmit={submit}>
        <Stack>
          <Text fw={600}>{job.title} · {job.company_name}</Text>
          <Text size="sm">Nhà tuyển dụng sẽ thấy lý do gỡ và không thể mở lại tin. Hồ sơ đã nộp vẫn được giữ.</Text>
          <Textarea required label="Lý do gỡ" maxLength={1000} minRows={3} value={reason}
            error={invalid && "Vui lòng nhập lý do gỡ tin."} disabled={saving}
            onChange={(event) => {
              setReason(event.currentTarget.value);
              setInvalid(false);
            }}
          />
          {failure && <Alert color="red" role="alert">{failure}</Alert>}
          <Group justify="end">
            <Button variant="default" disabled={saving} onClick={onClose}>Hủy</Button>
            <Button type="submit" color="red" loading={saving}>Xác nhận gỡ</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export default function JobModerationPage() {
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState(null);
  const [notice, setNotice] = useState(null);
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const page = Math.max(1, parseInt(params.get("page"), 10) || 1);
  const query = { q, status, page, page_size: PAGE_SIZE };
  const { data, error, loading, reload, setData } = useApiData(
    (signal) => apiGet(LIST, { query, signal }),
    [q, status, page],
  );

  function update(key, value) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, String(value));
    else next.delete(key);
    setParams(next);
  }

  function onChanged(updated, message = "Đã gỡ") {
    setTarget(null);
    setNotice({ color: "teal", text: `${message} tin “${updated.title}”.` });
    if (status) {
      // Sau khi đổi trạng thái, tin không còn thuộc bộ lọc hiện tại.
      if (page > 1 && data.results.length === 1) update("page", page - 1);
      else reload();
    } else {
      setData((prev) => ({
        ...prev,
        results: prev.results.map((job) => job.id === updated.id ? { ...job, ...updated } : job),
      }));
    }
  }

  async function onStale(job, message) {
    // Tải lại danh sách ngay để bảng hiện trạng thái mới. Nếu tin vẫn giữ trạng thái cũ
    // (tin quá hạn nộp, hoặc chủ tin vừa sửa rồi gửi lại) thì giữ hộp thoại với nội dung mới.
    let fresh;
    try {
      fresh = await apiGet(LIST, { query });
    } catch {
      return;
    }
    setData(fresh);
    const row = fresh.results.find((item) => item.id === job.id);
    if (row?.status === job.status) {
      setTarget((current) => (current?.id === row.id ? row : current));
      return;
    }
    setTarget(null);
    setNotice({ color: "orange", text: `${message} Tin “${job.title}” đã đổi trạng thái; danh sách đã cập nhật.` });
  }

  return (
    <Stack>
      <PageHeader title="Kiểm duyệt tin" />
      <Group align="end">
        <form onSubmit={(event) => {
          event.preventDefault();
          update("q", event.currentTarget.elements.search.value.trim());
        }}>
          <Group align="end" gap="xs">
            <TextInput key={q} name="search" label="Tiêu đề hoặc công ty" defaultValue={q} maxLength={200} />
            <Button type="submit">Tìm</Button>
          </Group>
        </form>
        <NativeSelect label="Trạng thái" data={filters} value={status}
          onChange={(event) => update("status", event.currentTarget.value)} />
      </Group>
      {notice && (
        <Alert color={notice.color} role={notice.color === "teal" ? undefined : "alert"} withCloseButton
          onClose={() => setNotice(null)}>{notice.text}</Alert>
      )}
      {loading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> :
        !data.results.length ? <EmptyState title="Không tìm thấy tin tuyển dụng" /> : (
          <>
            <Table.ScrollContainer minWidth={650}>
              <Table verticalSpacing="md" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    {["Tin tuyển dụng", "Công ty", "Ngày tạo", "Trạng thái", "Thao tác"].map((label) =>
                      <Table.Th key={label}>{label}</Table.Th>)}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.results.map((job) => (
                    <Table.Tr key={job.id}>
                      <Table.Td maw={320} style={{ overflowWrap: "anywhere" }}>
                        {job.status === "Open" || job.status === "Closed" ?
                          <Anchor component={Link} to={`/jobs/${job.id}`}>{job.title}</Anchor> : job.title}
                      </Table.Td>
                      <Table.Td>{job.company_name}</Table.Td>
                      <Table.Td>{formatDate(job.created_at)}</Table.Td>
                      <Table.Td maw={300}>
                        <StatusBadge job status={job.status} />
                        {job.status === "Removed" && (
                          <Text size="sm" style={{ overflowWrap: "anywhere" }}>{job.removed_reason}</Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        {job.status === "Pending" && (
                          <Button size="xs" onClick={() => setTarget(job)}>Xem và duyệt</Button>
                        )}
                        {["Open", "Closed"].includes(job.status) && (
                          <Button color="red" variant="light" size="xs" onClick={() => setTarget(job)}>Gỡ tin</Button>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {data.count > PAGE_SIZE && (
              <Pagination total={Math.ceil(data.count / PAGE_SIZE)} value={page} onChange={(n) => update("page", n)} />
            )}
          </>
        )}
      {target && (target.status === "Pending" ? (
        <ReviewJob job={target} onClose={() => setTarget(null)} onReviewed={onChanged} onStale={onStale} />
      ) : (
        <RemoveJob job={target} onClose={() => setTarget(null)} onRemoved={onChanged} onStale={onStale} />
      ))}
    </Stack>
  );
}
