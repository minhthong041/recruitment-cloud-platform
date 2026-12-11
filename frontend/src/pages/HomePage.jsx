import { Anchor, Box, Button, Group, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from "@mantine/core";
import { IconMapPin, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiGet } from "../api/client.js";
import { useJobTracking } from "../api/tracking.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { FeaturedCompanies, useLatestJobs } from "../components/FeaturedCompanies.jsx";
import { JobGrid } from "../components/JobCard.jsx";
import { useApiData } from "../hooks/useApiData.js";
import classes from "./HomePage.module.css";

export const LATEST_COUNT = 6;
const TOP_SKILLS = 8;

/** Kỹ năng xuất hiện nhiều nhất trong các tin mới nhất (JobSummary[]); hòa thì giữ thứ tự xuất hiện. */
export function rankSkills(jobs, limit = TOP_SKILLS) {
  const bySlug = new Map();
  for (const job of jobs) {
    for (const skill of job.skills ?? []) {
      const entry = bySlug.get(skill.slug) ?? { slug: skill.slug, name: skill.name, count: 0 };
      entry.count += 1;
      bySlug.set(skill.slug, entry);
    }
  }
  return [...bySlug.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Đường dẫn tới danh sách việc làm kèm bộ lọc (bỏ tham số rỗng). */
export function jobsUrl(filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `/jobs?${query}` : "/jobs";
}

/** Tên tỉnh/thành bỏ tiền tố hành chính cho gọn: "Thành phố Hà Nội" → "Hà Nội". */
export function shortProvinceName(name) {
  return name.replace(/^(Thành phố|Tỉnh)\s+/u, "");
}

/** Khối tìm kiếm đầu trang: từ khóa + tỉnh/thành → /jobs?q=…&province_code=…; dưới là các kỹ năng được tuyển nhiều. */
function SearchHero({ total, skills }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [province, setProvince] = useState("");
  const provinces = useApiData((signal) => apiGet("/api/jobs/provinces", { signal }), []);
  const provinceOptions = (provinces.data ?? []).map((p) => ({ value: p.code, label: shortProvinceName(p.name) }));

  function submit(event) {
    event.preventDefault();
    navigate(jobsUrl({ q: q.trim(), province_code: province }));
  }

  return (
    <Box component="section" aria-labelledby="home-title" className={classes.hero}>
      <Title order={1} id="home-title" className={classes.heroTitle}>
        Bạn muốn làm việc gì?
      </Title>
      <Text className={classes.meta} mt={6}>
        {total !== null
          ? `${total.toLocaleString("vi-VN")} việc làm đang tuyển, từ kế toán, bán hàng tới lập trình.`
          : "Việc làm từ kế toán, bán hàng tới lập trình."}
      </Text>

      <form onSubmit={submit} className={classes.searchBar}>
        <TextInput
          aria-label="Từ khóa"
          variant="unstyled"
          size="md"
          leftSection={<IconSearch size={18} stroke={1.6} />}
          placeholder="Chức danh hoặc kỹ năng, ví dụ: kế toán"
          value={q}
          onChange={(event) => setQ(event.currentTarget.value)}
          maxLength={200}
          className={classes.keyword}
        />
        <Select
          aria-label="Tỉnh/thành"
          variant="unstyled"
          size="md"
          leftSection={<IconMapPin size={18} stroke={1.6} />}
          placeholder="Mọi tỉnh/thành"
          data={provinceOptions}
          value={province || null}
          onChange={(value) => setProvince(value ?? "")}
          disabled={provinces.loading && !provinces.data}
          searchable
          clearable
          nothingFoundMessage="Không có tỉnh/thành này"
          className={classes.province}
        />
        <Button type="submit" size="md" className={classes.submit}>
          Tìm việc
        </Button>
      </form>

      {skills.length > 0 && (
        <Group gap={8} mt="md" align="center">
          <Text size="sm" className={classes.meta}>
            Được tuyển nhiều:
          </Text>
          {skills.map((skill) => (
            <Button
              key={skill.slug}
              component={Link}
              to={jobsUrl({ skills: skill.slug })}
              variant="outline"
              radius="xl"
              size="compact-sm"
              className={classes.skill}
            >
              {skill.name}
            </Button>
          ))}
        </Group>
      )}
    </Box>
  );
}

const CANDIDATE_STEPS = [
  { title: "Tạo hồ sơ", text: "Ghi kỹ năng, kinh nghiệm và nơi muốn làm. Hồ sơ dùng lại cho mọi lần ứng tuyển." },
  { title: "Nộp hồ sơ kèm CV", text: "Tải CV lên một lần ở tin bạn chọn, thêm vài dòng giới thiệu nếu muốn." },
  { title: "Theo dõi kết quả", text: "Chuông thông báo và email báo ngay khi nhà tuyển dụng duyệt hoặc từ chối." },
];

const EMPLOYER_STEPS = [
  { title: "Giới thiệu công ty", text: "Logo, mô tả và website hiện trên mọi tin bạn đăng." },
  { title: "Đăng tin tuyển dụng", text: "Ghi mức lương, nơi làm, hình thức và kỹ năng cần để đúng người tìm thấy tin." },
  { title: "Duyệt hồ sơ", text: "Xem CV, chọn duyệt hoặc từ chối; ứng viên nhận thông báo ngay." },
];

function Steps({ title, steps, action }) {
  return (
    <Stack gap="md" className={classes.track}>
      <Title order={3} size="h4">
        {title}
      </Title>
      <ol className={classes.steps}>
        {steps.map((step) => (
          <li key={step.title} className={classes.step}>
            <Text fw={600}>{step.title}</Text>
            <Text size="sm" c="dimmed">
              {step.text}
            </Text>
          </li>
        ))}
      </ol>
      {action}
    </Stack>
  );
}

/** Nút cuối mỗi cột: khách thì đăng ký, người đã đăng nhập thì tới trang làm việc của vai trò mình. */
function StepAction({ role }) {
  const auth = useAuth();
  if (!auth.isAuthenticated) {
    return (
      <Button component={Link} to="/register" variant="light" w="fit-content">
        {role === ROLES.CANDIDATE ? "Đăng ký tài khoản ứng viên" : "Đăng ký tài khoản nhà tuyển dụng"}
      </Button>
    );
  }
  if (auth.role !== role) return null;
  const target = role === ROLES.CANDIDATE ? ["/candidate/profile", "Mở hồ sơ của tôi"] : ["/employer/jobs/new", "Đăng tin mới"];
  return (
    <Button component={Link} to={target[0]} variant="light" w="fit-content">
      {target[1]}
    </Button>
  );
}

/** Trang chủ: câu tìm kiếm, việc mới đăng, công ty đang tuyển nhiều, các bước cho ứng viên và nhà tuyển dụng. */
export default function HomePage() {
  const latest = useLatestJobs();
  const track = useJobTracking();
  const jobs = latest.data?.results ?? [];
  const newest = jobs.slice(0, LATEST_COUNT);

  return (
    <Stack gap={48}>
      <SearchHero total={latest.data ? latest.data.count : null} skills={rankSkills(jobs)} />

      {!latest.error && (latest.loading || newest.length > 0) && (
        <Stack gap="sm" component="section" aria-label="Việc mới đăng">
          <Group justify="space-between" align="baseline">
            <Title order={2} size="h3">
              Việc mới đăng
            </Title>
            <Anchor component={Link} to="/jobs" fw={600}>
              Xem tất cả việc làm
            </Anchor>
          </Group>
          {latest.loading ? (
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} height={132} radius="md" />
              ))}
            </SimpleGrid>
          ) : (
            <JobGrid jobs={newest} onJobClick={(job) => track(job.id, "CLICK", "search")} />
          )}
        </Stack>
      )}

      <FeaturedCompanies latest={latest} />

      <Stack gap="lg" component="section" aria-label="Bắt đầu">
        <Title order={2} size="h3">
          Bắt đầu chỉ với ba bước
        </Title>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing={40}>
          <Steps title="Nếu bạn đang tìm việc" steps={CANDIDATE_STEPS} action={<StepAction role={ROLES.CANDIDATE} />} />
          <Steps title="Nếu bạn đang tuyển người" steps={EMPLOYER_STEPS} action={<StepAction role={ROLES.EMPLOYER} />} />
        </SimpleGrid>
      </Stack>

      <Text c="dimmed" size="sm" ta="center">
        Recruitment Cloud là đồ án môn Điện toán đám mây, chạy trên AWS.{" "}
        <Anchor component={Link} to="/about" size="sm">
          Xem cách hệ thống được xây dựng
        </Anchor>
      </Text>
    </Stack>
  );
}
