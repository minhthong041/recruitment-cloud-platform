import { Alert, Button, Group, Pagination, Paper, Stack, Tabs, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { apiGet } from "../../api/client.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { StatusBadge } from "../../components/StatusBadge.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { timeAgo } from "../../utils/jobs.js";
import classes from "./JobModerationPage.module.css";
import { JobReviewPanel } from "./JobReviewPanel.jsx";
import { useJobStats } from "./jobStats.jsx";

const PAGE_SIZE = 20;
const LIST = "/api/jobs/admin";
const ALL = "all";
const TABS = [
  { value: "Pending", label: "Chờ duyệt" },
  { value: "Open", label: "Đang tuyển" },
  { value: "Closed", label: "Đã đóng" },
  { value: "Draft", label: "Nháp" },
  { value: "Removed", label: "Đã gỡ" },
  { value: ALL, label: "Tất cả" },
];

export default function JobModerationPage() {
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState(null);
  // Chuyển tin do người dùng bấm hoặc do vừa xử lý xong thì đưa focus tới tin mới; mở trang lần đầu thì không.
  const moveFocus = useRef(false);
  const { data: stats, reload: reloadStats } = useJobStats();

  const q = params.get("q") ?? "";
  const tab = TABS.some(({ value }) => value === params.get("status")) ? params.get("status") : "Pending";
  const page = Math.max(1, parseInt(params.get("page"), 10) || 1);
  const jobId = params.get("job");

  const query = { q, status: tab === ALL ? "" : tab, page, page_size: PAGE_SIZE };
  const view = JSON.stringify(query);
  // Gắn `view` vào kết quả: đổi thẻ hoặc trang thì không hiện danh sách cũ dưới thẻ mới.
  const load = async (signal) => ({ ...(await apiGet(LIST, { query, signal })), view });
  const { data, error, reload, setData } = useApiData(load, [view]);
  const ready = data?.view === view;
  const jobs = ready ? data.results : [];
  // Chưa chọn tin: máy tính đọc sẵn tin đầu, điện thoại chỉ hiện danh sách (xem .split trong CSS).
  const selected = jobId ? jobs.find((job) => job.id === jobId) : jobs[0];

  // Chỗ admin đang xem lúc này: request xong trễ thì so với đây để không kéo admin về thẻ, trang hoặc tin cũ.
  const latest = useRef(null);
  useEffect(() => {
    latest.current = { view, jobId };
    return () => {
      latest.current = null;
    };
  }, [view, jobId]);
  const leftView = () => latest.current?.view !== view;
  const movedFrom = (id) => Boolean(latest.current?.jobId) && latest.current.jobId !== id;

  /** Đổi tham số trên URL; đổi bộ lọc thì về trang 1 và bỏ tin đang chọn. */
  function update(changes, options) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries({ page: null, job: null, ...changes })) {
      if (value) next.set(key, String(value));
      else next.delete(key);
    }
    setParams(next, options);
  }

  const keepPage = page > 1 ? page : null;

  function select(id) {
    moveFocus.current = true;
    setNotice(null);
    // Nút Quay lại đưa về danh sách, không đi qua từng tin đã xem.
    update({ page: keepPage, job: id }, { replace: Boolean(jobId) });
  }

  function onDone(updated, message) {
    setNotice({ color: "teal", text: `${message} tin “${updated.title}”.` });
    reloadStats();
    if (leftView()) return;
    if (tab === ALL) {
      setData((prev) => ({
        ...prev,
        results: prev.results.map((job) => (job.id === updated.id ? { ...job, ...updated } : job)),
      }));
      return;
    }
    // Tin không còn thuộc thẻ này: bỏ khỏi danh sách và mở tin kế tiếp.
    const index = jobs.findIndex((job) => job.id === updated.id);
    const rest = jobs.filter((job) => job.id !== updated.id);
    if (!rest.length && page > 1) {
      update({ page: page - 1 }, { replace: true });
      return;
    }
    setData((prev) => ({ ...prev, count: prev.count - 1, results: rest }));
    if (!movedFrom(updated.id)) {
      moveFocus.current = true;
      update({ page: keepPage, job: rest[Math.min(index, rest.length - 1)]?.id }, { replace: true });
    }
    reload();
  }

  async function onStale(job, message) {
    // Tải lại ngay để hiện trạng thái mới. Tin vẫn giữ trạng thái cũ (quá hạn nộp, hoặc chủ tin vừa sửa rồi
    // gửi lại) thì khung đọc giữ nguyên, chỉ thay nội dung mới.
    let fresh;
    try {
      fresh = await load();
    } catch {
      return;
    }
    reloadStats();
    if (leftView()) return;
    setData(fresh);
    const row = fresh.results.find((item) => item.id === job.id);
    if (row?.status === job.status) return;
    setNotice({ color: "orange", text: `${message} Tin “${job.title}” đã đổi trạng thái; danh sách đã cập nhật.` });
    if (!row && !movedFrom(job.id)) update({ page: keepPage }, { replace: true });
  }

  return (
    <Stack gap={0} className={classes.page}>
      <PageHeader title="Kiểm duyệt tin" actions={(
        <form role="search" onSubmit={(event) => {
          event.preventDefault();
          setNotice(null);
          update({ q: event.currentTarget.elements.search.value.trim() });
        }}>
          <Group align="end" gap="xs" wrap="nowrap">
            <TextInput key={q} name="search" type="search" label="Tiêu đề hoặc công ty" defaultValue={q} maxLength={200} />
            <Button type="submit" variant="default">Tìm</Button>
          </Group>
        </form>
      )} />
      {notice && (
        <Alert color={notice.color} role={notice.color === "teal" ? "status" : "alert"} withCloseButton mb="md"
          closeButtonLabel="Đóng thông báo" onClose={() => setNotice(null)}>{notice.text}</Alert>
      )}
      <Tabs value={tab} className={classes.fill} onChange={(value) => {
        setNotice(null);
        moveFocus.current = false;
        update({ status: value === "Pending" ? null : value });
      }}>
        <Tabs.List className={classes.tabs} aria-label="Trạng thái tin">
          {TABS.map(({ value, label }) => (
            <Tabs.Tab key={value} value={value} rightSection={stats && (
              <Text span size="sm" c="gray.7">{(value === ALL ? stats.total : stats.by_status[value]).toLocaleString("vi-VN")}</Text>
            )}>{label}</Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value={tab} pt="md" className={classes.fill}>
          {error ? <ErrorState error={error} onRetry={reload} /> : !ready ? <LoadingState /> : !jobs.length ? (
            q ? <EmptyState title="Không tìm thấy tin tuyển dụng" description="Thử từ khóa ngắn hơn hoặc xem thẻ khác." />
              : tab === "Pending" ? <EmptyState title="Đã duyệt hết tin" description="Tin nhà tuyển dụng gửi lên sẽ hiện ở đây." />
                : <EmptyState title="Chưa có tin nào ở trạng thái này" />
          ) : (
            <Paper withBorder className={classes.split} data-open={jobId ? "" : undefined}>
              <div className={classes.queue}>
                <ul aria-label="Danh sách tin">
                  {jobs.map((job) => (
                    <li key={job.id}>
                      <UnstyledButton className={classes.item} data-selected={job.id === selected?.id || undefined}
                        aria-current={job.id === jobId ? "true" : undefined}
                        onClick={() => select(job.id)}>
                        <span className={classes.itemTitle}>{job.title}</span>
                        <span className={classes.itemCompany}>{job.company_name}</span>
                        <span className={classes.itemMeta}>
                          Tạo {timeAgo(job.created_at)}
                          {tab === ALL && <StatusBadge job status={job.status} />}
                        </span>
                      </UnstyledButton>
                    </li>
                  ))}
                </ul>
                {data.count > PAGE_SIZE && (
                  <Pagination size="sm" siblings={0} p="sm" total={Math.ceil(data.count / PAGE_SIZE)} value={page}
                    onChange={(value) => {
                      moveFocus.current = false;
                      update({ page: value });
                    }} />
                )}
              </div>
              {selected ? (
                <JobReviewPanel key={selected.id} job={selected} focus={moveFocus.current}
                  onBack={() => update({ page: keepPage }, { replace: true })} onDone={onDone} onStale={onStale} />
              ) : (
                <div className={classes.panel}>
                  <EmptyState title="Tin này không còn trong danh sách" description="Tin có thể đã được xử lý hoặc nằm ở thẻ khác."
                    action={<Button variant="light" onClick={() => update({ page: keepPage }, { replace: true })}>Về danh sách</Button>} />
                </div>
              )}
            </Paper>
          )}
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
