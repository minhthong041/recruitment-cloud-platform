import { Anchor, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";
import { apiGet } from "../../api/client.js";
import { ROLE_LABELS } from "../../auth/mode.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { timeAgo } from "../../utils/jobs.js";
import classes from "./OverviewPage.module.css";
import { loadStats, useJobStats } from "./jobStats.jsx";

const QUEUE_SIZE = 5;

const ACCOUNTS = { path: "/api/users/stats", group: "by_role", keys: ["candidate", "employer", "admin"],
  extra: ["active", "locked", "new_last_7_days"] };
const APPLICATIONS = { path: "/api/applications/stats", group: "by_status",
  keys: ["Pending", "Reviewed", "Interviewing", "Approved", "Rejected"] };

const JOB_ROWS = [
  { key: "Pending", label: "Chờ duyệt", color: "orange.5" },
  { key: "Open", label: "Đang tuyển", color: "peacock.7" },
  { key: "Closed", label: "Đã đóng", color: "gray.6" },
  { key: "Draft", label: "Nháp", color: "gray.4" },
  { key: "Removed", label: "Đã gỡ", color: "red.6" },
].map((row) => ({ ...row, to: `/admin/jobs?status=${row.key}` }));

const APPLICATION_ROWS = [
  { key: "Pending", label: "Chờ xem", color: "yellow.5" },
  { key: "Reviewed", label: "Đã xem", color: "blue.5" },
  { key: "Interviewing", label: "Phỏng vấn", color: "violet.5" },
  { key: "Approved", label: "Đã duyệt", color: "green.6" },
  { key: "Rejected", label: "Từ chối", color: "red.6" },
];

const ACCOUNT_ROWS = [
  { key: "candidate", color: "peacock.7" },
  { key: "employer", color: "orange.5" },
  { key: "admin", color: "gray.6" },
].map((row) => ({ ...row, label: ROLE_LABELS[row.key], to: `/admin/accounts?role=${row.key}` }));

const ACCOUNT_NOTES = [
  { key: "active", label: "Đang hoạt động", to: "/admin/accounts?is_active=true" },
  { key: "locked", label: "Đã khóa", to: "/admin/accounts?is_active=false" },
  { key: "new_last_7_days", label: "Mới trong 7 ngày qua" },
];

const cssColor = (color) => `var(--mantine-color-${color.replace(".", "-")})`;
const number = (value) => value.toLocaleString("vi-VN");

function CountRow({ label, value, color, to }) {
  return (
    <div className={classes.count}>
      <dt>
        {color && <span className={classes.dot} style={{ background: cssColor(color) }} />}
        {to ? <Anchor component={Link} to={to} c="inherit" size="sm">{label}</Anchor> : label}
      </dt>
      <dd>{number(value)}</dd>
    </div>
  );
}

/** Một nhóm số liệu: tổng, thanh tỉ lệ và số từng loại. Mỗi nhóm tải riêng nên một API lỗi không che hai nhóm kia. */
function StatsSection({ title, stats, group, rows, notes }) {
  const { data, loading, error, reload } = stats;
  return (
    <section aria-label={title} className={classes.section}>
      <Title order={3} size="md">{title}</Title>
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? (loading && <LoadingState />) : (
        <>
          <Text className={classes.total}>{number(data.total)}</Text>
          <div className={classes.bar} aria-hidden="true">
            {rows.filter(({ key }) => data[group][key] > 0).map(({ key, color }) => (
              <span key={key} style={{ flexGrow: data[group][key], background: cssColor(color) }} />
            ))}
          </div>
          <dl className={classes.counts}>
            {rows.map(({ key, ...row }) => <CountRow key={key} {...row} value={data[group][key]} />)}
          </dl>
          {notes && (
            <dl className={`${classes.counts} ${classes.notes}`}>
              {notes.map(({ key, ...row }) => <CountRow key={key} {...row} value={data[key]} />)}
            </dl>
          )}
        </>
      )}
    </section>
  );
}

function ReviewQueue() {
  const { data, loading, error, reload } = useApiData(
    (signal) => apiGet("/api/jobs/admin", { query: { status: "Pending", page: 1, page_size: QUEUE_SIZE }, signal }),
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return loading && <LoadingState />;
  if (!data.count) {
    return (
      <Paper withBorder p="lg">
        <Title order={3} size="lg">Không có tin nào chờ duyệt</Title>
        <Text c="dimmed" size="sm" mt={4}>Tin nhà tuyển dụng gửi lên sẽ hiện ở đây.</Text>
      </Paper>
    );
  }
  return (
    <Paper component="section" aria-label="Tin chờ duyệt" withBorder className={classes.queue}>
      <Group justify="space-between" p="lg">
        <Title order={3} size="lg">{number(data.count)} tin đang chờ duyệt</Title>
        <Button component={Link} to="/admin/jobs">Duyệt tin</Button>
      </Group>
      <ul className={classes.jobs}>
        {data.results.map((job) => (
          <li key={job.id}>
            <Link to={`/admin/jobs?job=${job.id}`} className={classes.job}>
              <span className={classes.jobTitle}>{job.title}</span>
              <span className={classes.jobCompany}>{job.company_name}</span>
              <span className={classes.jobTime}>Tạo {timeAgo(job.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Paper>
  );
}

export default function OverviewPage() {
  const jobs = useJobStats();
  const applications = useApiData((signal) => loadStats(APPLICATIONS, signal));
  const accounts = useApiData((signal) => loadStats(ACCOUNTS, signal));
  return (
    <Stack gap="md">
      <PageHeader title="Tổng quan" />
      <ReviewQueue />
      <Paper withBorder className={classes.stats}>
        <StatsSection title="Tin tuyển dụng" stats={jobs} group="by_status" rows={JOB_ROWS} />
        <StatsSection title="Hồ sơ ứng tuyển" stats={applications} group="by_status" rows={APPLICATION_ROWS} />
        <StatsSection title="Tài khoản" stats={accounts} group="by_role" rows={ACCOUNT_ROWS} notes={ACCOUNT_NOTES} />
      </Paper>
    </Stack>
  );
}
