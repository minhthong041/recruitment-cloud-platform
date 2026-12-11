import {
  Alert,
  Box,
  Button,
  Center,
  Group,
  MultiSelect,
  Pagination,
  Paper,
  SegmentedControl,
  Select,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconAlertCircle, IconList, IconMapPin, IconSearch, IconSparkles } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { apiGet } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { FeaturedCompanies, useLatestJobs } from "../components/FeaturedCompanies.jsx";
import { useJobTracking } from "../api/tracking.js";
import { JobGrid } from "../components/JobCard.jsx";
import { DEFAULT_CURRENCY, JobFilters } from "../components/JobFilters.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { RecommendedJobs } from "../components/RecommendedJobs.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { WORK_MODEL_LABELS } from "../utils/jobs.js";

export const PAGE_SIZE = 12;
// Tham số lọc của GET /api/jobs (docs/openapi/job-service.yaml), giữ trên URL để chia sẻ link và dùng nút Back.
const FILTER_KEYS = ["q", "province_code", "skills", "work_model", "employment_type", "salary_min", "currency"];
// `?view=recommended`: ứng viên xem việc làm gợi ý (GET /api/recommendations) thay cho kết quả tìm kiếm.
export const RECOMMENDED_VIEW = "recommended";

async function loadCatalog(signal) {
  const [provinces, skills, workModels, currencies] = await Promise.all([
    apiGet("/api/jobs/provinces", { signal }),
    apiGet("/api/jobs/skills", { signal }),
    apiGet("/api/jobs/work-models", { signal }),
    apiGet("/api/jobs/currencies", { signal }),
  ]);
  return {
    provinces: provinces.map((p) => ({ value: p.code, label: p.name })),
    skills: skills.map((s) => ({ value: s.slug, label: s.name })),
    workModels: workModels.map((w) => ({ value: w.name, label: WORK_MODEL_LABELS[w.name] ?? w.name })),
    currencies: currencies.map((c) => ({ value: c.code, label: c.code })),
  };
}

/** `page` trên URL → số nguyên >= 1. */
function readPage(params) {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  return Number.isFinite(page) && page > 1 ? page : 1;
}

function ViewSwitch({ value, onChange }) {
  // Điện thoại: chữ nhỏ hơn và trải hết bề ngang để hai nút không tràn ra ngoài màn hình 320px.
  const narrow = useMediaQuery("(max-width: 36em)");
  const item = (icon, label, view) => ({
    value: view,
    label: (
      <Center style={{ gap: 6 }}>
        {icon}
        <span>{label}</span>
      </Center>
    ),
  });
  return (
    <SegmentedControl
      aria-label="Chế độ xem"
      value={value}
      onChange={onChange}
      color="peacock"
      radius="xl"
      mb="md"
      size={narrow ? "xs" : "sm"}
      fullWidth={narrow}
      data={[
        item(<IconList size={16} />, "Tất cả việc làm", "all"),
        item(<IconSparkles size={16} />, "Gợi ý cho bạn", RECOMMENDED_VIEW),
      ]}
    />
  );
}

/**
 * Danh sách việc làm công khai: khối tìm kiếm màu, dải công ty, hàng nút lọc, lưới thẻ; phân trang theo GET /api/jobs.
 * Ứng viên có thêm nút chuyển sang việc làm gợi ý.
 */
export default function JobsPage() {
  const [params, setParams] = useSearchParams();
  const { role } = useAuth();
  const track = useJobTracking();
  const canRecommend = role === ROLES.CANDIDATE;
  const recommended = canRecommend && params.get("view") === RECOMMENDED_VIEW;
  const filters = Object.fromEntries(FILTER_KEYS.map((key) => [key, params.get(key) ?? ""]));
  const page = readPage(params);
  // `currency` một mình không lọc gì (chỉ đi kèm `salary_min`), nên không tính là đang lọc.
  const hasFilters = FILTER_KEYS.some((key) => key !== "currency" && filters[key] !== "");

  const ordering = params.get("ordering") ?? "";

  const query = {
    ...filters,
    ordering,
    // `currency` chỉ có tác dụng khi có `salary_min`.
    currency: filters.salary_min ? filters.currency || DEFAULT_CURRENCY : "",
    page,
    page_size: PAGE_SIZE,
  };
  const queryKey = JSON.stringify(query);
  // Chế độ gợi ý ẩn danh sách tìm kiếm nên không gọi GET /api/jobs.
  const jobs = useApiData(
    (signal) => (recommended ? Promise.resolve(null) : apiGet("/api/jobs", { query, signal })),
    [queryKey, recommended],
  );
  const catalog = useApiData(loadCatalog, []);
  const latest = useLatestJobs();

  // Kỹ năng và tỉnh/thành là bản nháp: chỉ lọc khi bấm "Tìm việc" (hoặc Enter) hoặc khi chọn một nút lọc;
  // đồng bộ lại khi URL đổi (Back, link chia sẻ, phân trang).
  const [draftQ, setDraftQ] = useState(filters.q);
  const [draftSkills, setDraftSkills] = useState(filters.skills);
  const [draftProvince, setDraftProvince] = useState(filters.province_code);
  // Theo mỗi lần điều hướng (kể cả "Xóa lọc", Back) chứ không chỉ khi giá trị đổi: bản nháp chưa áp dụng phải mất theo.
  const { key: locationKey } = useLocation();
  useEffect(() => {
    setDraftQ(filters.q);
    setDraftSkills(filters.skills);
    setDraftProvince(filters.province_code);
  }, [locationKey]);

  function update(changes) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        if (value === "" || value == null) next.delete(key);
        else next.set(key, String(value));
      }
      if (!("page" in changes)) next.delete("page"); // đổi bộ lọc thì về trang 1
      if (!("view" in changes)) next.delete("view"); // tìm kiếm, lọc thì quay về danh sách tất cả
      return next;
    });
  }

  function search(event) {
    event.preventDefault();
    const text = draftQ.trim();
    if (recommended || text !== filters.q || draftSkills !== filters.skills || draftProvince !== filters.province_code) {
      update({ q: text, skills: draftSkills, province_code: draftProvince });
    }
  }

  // Link cũ trỏ tới trang không còn (ít tin hơn) → API trả 404: về trang 1.
  useEffect(() => {
    if (jobs.error?.status === 404 && page > 1) update({ page: "" });
  }, [jobs.error, page]);

  const options = catalog.data ?? { provinces: [], skills: [], workModels: [], currencies: [] };
  const catalogLoading = catalog.loading && !catalog.data;
  const totalPages = jobs.data ? Math.max(1, Math.ceil(jobs.data.count / PAGE_SIZE)) : 1;

  let content;
  if (recommended) content = null; // danh sách tìm kiếm bị ẩn, không tải
  else if (jobs.loading) content = <LoadingState />;
  else if (jobs.error) content = <ErrorState error={jobs.error} onRetry={jobs.reload} />;
  // Vừa rời chế độ gợi ý: lượt render đầu chưa bắt đầu tải nên `data` còn null.
  else if (!jobs.data) content = <LoadingState />;
  else if (jobs.data.results.length === 0) {
    content = (
      <EmptyState
        title="Không tìm thấy việc làm phù hợp"
        description={hasFilters ? "Thử bỏ bớt bộ lọc." : "Hiện chưa có tin tuyển dụng nào."}
      />
    );
  } else {
    content = (
      <>
        <JobGrid jobs={jobs.data.results} onJobClick={(job) => track(job.id, "CLICK", "search")} />
        {totalPages > 1 && (
          <Group justify="center" mt="lg">
            <Pagination value={page} onChange={(value) => update({ page: value > 1 ? value : "" })} total={totalPages} />
          </Group>
        )}
      </>
    );
  }
  const showCount = jobs.data && jobs.data.results.length > 0;

  return (
    <>
      <Box
        p={{ base: "md", sm: "xl" }}
        mb="lg"
        style={{
          borderRadius: "var(--mantine-radius-lg)",
          background: "linear-gradient(135deg, var(--mantine-color-peacock-9), var(--mantine-color-peacock-6))",
        }}
      >
        <Title order={2} c="white">
          Tìm công việc phù hợp với bạn
        </Title>
        {latest.data && (
          <Text c="peacock.1" mt={4}>
            {latest.data.count.toLocaleString("vi-VN")} việc làm đang tuyển
          </Text>
        )}
        <Paper component="form" onSubmit={search} p="xs" mt="md" radius="md">
          <Group gap="xs" wrap="wrap">
            <TextInput
              aria-label="Từ khóa"
              variant="unstyled"
              leftSection={<IconSearch size={18} stroke={1.5} />}
              placeholder="Chức danh, từ khóa…"
              value={draftQ}
              onChange={(event) => setDraftQ(event.currentTarget.value)}
              maxLength={200}
              style={{ flex: "2 1 200px", minWidth: 0 }}
            />
            <MultiSelect
              aria-label="Kỹ năng"
              variant="unstyled"
              placeholder={draftSkills ? undefined : "Gõ kỹ năng: Kế toán, Bán hàng, React…"}
              data={options.skills}
              value={draftSkills ? draftSkills.split(",") : []}
              onChange={(values) => setDraftSkills(values.join(","))}
              disabled={catalogLoading}
              searchable
              clearable
              nothingFoundMessage="Không có kỹ năng này"
              style={{ flex: "2 1 240px", minWidth: 0 }}
            />
            <Select
              aria-label="Tỉnh/thành"
              variant="unstyled"
              leftSection={<IconMapPin size={18} stroke={1.5} />}
              placeholder="Tất cả tỉnh/thành"
              data={options.provinces}
              value={draftProvince || null}
              onChange={(value) => setDraftProvince(value ?? "")}
              disabled={catalogLoading}
              searchable
              clearable
              nothingFoundMessage="Không có tỉnh/thành này"
              style={{ flex: "1 1 180px", minWidth: 0 }}
            />
            <Button type="submit" leftSection={<IconSearch size={18} />}>
              Tìm việc
            </Button>
          </Group>
        </Paper>
      </Box>

      {catalog.error && (
        <Alert color="yellow" icon={<IconAlertCircle />} mb="md">
          Không tải được danh mục tỉnh/thành, kỹ năng. Danh sách vẫn xem được.{" "}
          <Button variant="subtle" size="compact-xs" onClick={catalog.reload}>
            Thử lại
          </Button>
        </Alert>
      )}

      {/* Ngay dưới ô tìm kiếm: trên điện thoại thấy nút mà không phải cuộn qua dải công ty. */}
      {canRecommend && (
        <ViewSwitch
          value={recommended ? RECOMMENDED_VIEW : "all"}
          onChange={(view) => update({ view: view === RECOMMENDED_VIEW ? view : "" })}
        />
      )}

      <FeaturedCompanies latest={latest} />

      {recommended ? (
        <RecommendedJobs onShowAll={() => update({ view: "" })} />
      ) : (
        <>
          <JobFilters
            filters={filters}
            options={options}
            // Bản nháp đang hiện trong ô tìm kiếm được áp dụng cùng nút lọc, để kết quả khớp với những gì người dùng thấy.
            onChange={(changes) => update({ q: draftQ.trim(), skills: draftSkills, province_code: draftProvince, ...changes })}
            ordering={ordering}
            hasFilters={hasFilters}
            onClear={() => update(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])))}
          />

          {showCount && (
            <Text mb="sm" data-testid="job-count">
              <Text span fw={700} c="peacock.7">
                {jobs.data.count.toLocaleString("vi-VN")}
              </Text>{" "}
              việc làm phù hợp
            </Text>
          )}

          {content}
        </>
      )}
    </>
  );
}
