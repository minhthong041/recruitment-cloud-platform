import { Anchor, Text } from "@mantine/core";
import { Link } from "react-router";
import { apiGet } from "../api/client.js";
import { useApiData } from "../hooks/useApiData.js";
import classes from "./JobApplicationStats.module.css";

// Application Service chưa có API thống kê: lấy tối đa 50 hồ sơ của tin (GET /api/applications/received)
// rồi đếm theo trạng thái. Tin có hơn 50 hồ sơ thì đếm từng trạng thái bằng `count` (page_size=1).
const MAX_ITEMS = 50;
const COUNTED = ["Pending", "Approved", "Rejected"];

export async function loadCounts(jobId, signal) {
  const first = await apiGet("/api/applications/received", {
    query: { job_id: jobId, page_size: MAX_ITEMS },
    signal,
  });
  const total = first.count;
  let byStatus;
  if (total <= first.results.length) {
    byStatus = Object.fromEntries(COUNTED.map((s) => [s, first.results.filter((a) => a.status === s).length]));
  } else {
    const counts = await Promise.all(
      COUNTED.map((status) =>
        apiGet("/api/applications/received", {
          query: { job_id: jobId, status, page_size: 1 },
          signal,
        }).then((body) => body.count),
      ),
    );
    byStatus = Object.fromEntries(COUNTED.map((s, i) => [s, counts[i]]));
  }
  const { Pending: pending, Approved: approved, Rejected: rejected } = byStatus;
  return { total, pending, approved, rejected, processing: Math.max(0, total - pending - approved - rejected) };
}

export function applicationsLink(jobId, status) {
  const params = new URLSearchParams({ job_id: jobId });
  if (status) params.set("status", status);
  return `/employer/applications?${params}`;
}

const STATS = [
  { key: "pending", status: "Pending", label: "Chờ xem", aria: "chờ xem", color: "yellow", urgent: true },
  // Reviewed + Interviewing: bộ lọc chỉ nhận một trạng thái nên chỉ hiện số, không có liên kết.
  { key: "processing", status: null, label: "Đang xử lý", aria: "đang xử lý", color: "blue" },
  { key: "approved", status: "Approved", label: "Đã duyệt", aria: "đã duyệt", color: "green" },
  { key: "rejected", status: "Rejected", label: "Từ chối", aria: "bị từ chối", color: "red" },
];

function Stat({ stat, jobId, value }) {
  const { status, label, aria, color, urgent } = stat;
  const className = urgent && value > 0 ? `${classes.value} ${classes.urgent}` : classes.value;
  const c = value === 0 ? "dimmed" : urgent ? "peacock.7" : undefined;
  return (
    <div>
      <span className={classes.statLabel}>
        <span className={classes.dot} style={{ background: `var(--mantine-color-${color}-5)` }} />
        {label}
      </span>
      {status && value > 0 ? (
        <Anchor
          component={Link}
          to={applicationsLink(jobId, status)}
          aria-label={`${value} hồ sơ ${aria}`}
          underline="hover"
          className={className}
          c={c}
        >
          {value}
        </Anchor>
      ) : (
        <Text component="span" className={className} c={c}>
          {value}
        </Text>
      )}
    </div>
  );
}

function DistributionBar({ counts }) {
  const parts = STATS.filter((s) => counts[s.key] > 0);
  const summary = STATS.map((s) => `${counts[s.key]} ${s.aria}`).join(", ");
  return (
    <div className={classes.bar} role="img" aria-label={`Phân bổ hồ sơ: ${summary}`}>
      {parts.map((s) => (
        <span
          key={s.key}
          className={classes.segment}
          style={{ flexGrow: counts[s.key], background: `var(--mantine-color-${s.color}-5)` }}
        />
      ))}
    </div>
  );
}

/**
 * Số hồ sơ theo trạng thái của một tin (Chờ xem, Đang xử lý, Đã duyệt, Từ chối), liên kết tới danh sách
 * hồ sơ đã lọc (bộ lọc nằm trên URL) và thanh tỉ lệ. Trả hai phần để thẻ tin đặt vào lưới của nó:
 * `stats` (cột số liệu) và `bar` (thanh dưới cùng); `note` là thông báo thay thế khi chưa có số liệu.
 */
export function useJobApplicationStats(job) {
  const isDraft = job.status === "Draft";
  const { data, error, loading } = useApiData(
    (signal) => (isDraft ? Promise.resolve(null) : loadCounts(job.id, signal)),
    [job.id, isDraft],
  );

  if (isDraft) return { note: <Text size="sm" c="dimmed">Tin nháp chưa nhận hồ sơ.</Text> };
  if (loading) return { note: <Text size="sm" c="dimmed">Đang tải…</Text> };
  if (error) return { note: <Text size="sm" c="red">Không tải được số hồ sơ: {error.message}</Text> };
  return {
    stats: (
      <div className={classes.stats}>
        {STATS.map((stat) => (
          <Stat key={stat.key} stat={stat} jobId={job.id} value={data[stat.key]} />
        ))}
        <Anchor
          component={Link}
          to={applicationsLink(job.id, "")}
          size="sm"
          className={classes.all}
          aria-label={`${data.total} hồ sơ của tin này`}
        >
          {data.total === 0 ? "Chưa có hồ sơ" : `Xem tất cả ${data.total} hồ sơ`}
        </Anchor>
      </div>
    ),
    bar: <DistributionBar counts={data} />,
  };
}
