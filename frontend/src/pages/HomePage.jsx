import {
  Alert,
  Box,
  Button,
  Card,
  Divider,
  Grid,
  Group,
  MultiSelect,
  NumberInput,
  Pagination,
  Radio,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconAlertCircle, IconBriefcase, IconCash, IconDeviceLaptop, IconFilterOff, IconMapPin, IconSearch } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { apiGet } from "../api/client.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { ErrorState } from "../components/ErrorState.jsx";
import { FeaturedCompanies } from "../components/FeaturedCompanies.jsx";
import { JobCard } from "../components/JobCard.jsx";
import { LoadingState } from "../components/LoadingState.jsx";
import { useApiData } from "../hooks/useApiData.js";
import { EMPLOYMENT_TYPE_LABELS, WORK_MODEL_LABELS } from "../utils/jobs.js";

export const PAGE_SIZE = 12;
// Tham số lọc của GET /api/jobs (docs/openapi/job-service.yaml), giữ trên URL để chia sẻ link và dùng nút Back.
const FILTER_KEYS = ["province_code", "skills", "work_model", "employment_type", "salary_min", "currency"];
const DEFAULT_CURRENCY = "VND";
const EMPLOYMENT_TYPES = Object.entries(EMPLOYMENT_TYPE_LABELS).map(([value, label]) => ({ value, label }));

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

/** Danh sách việc làm công khai: bộ lọc nằm ngang phía trên, danh sách bên trái, công ty nổi bật bên phải; phân trang theo GET /api/jobs. */
export default function HomePage() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTER_KEYS.map((key) => [key, params.get(key) ?? ""]));
  const page = readPage(params);
  const hasFilters = FILTER_KEYS.some((key) => filters[key] !== "");

  const query = {
    ...filters,
    // `currency` chỉ có tác dụng khi có `salary_min`.
    currency: filters.salary_min ? filters.currency || DEFAULT_CURRENCY : "",
    page,
    page_size: PAGE_SIZE,
  };
  const queryKey = JSON.stringify(query);
  const jobs = useApiData((signal) => apiGet("/api/jobs", { query, signal }), [queryKey]);
  const catalog = useApiData(loadCatalog, []);

  // Lương nhập xong (rời ô hoặc Enter) mới lọc, tránh gọi API theo từng phím.
  const [salary, setSalary] = useState(filters.salary_min);
  useEffect(() => setSalary(filters.salary_min), [filters.salary_min]);

  function update(changes) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        if (value === "" || value == null) next.delete(key);
        else next.set(key, String(value));
      }
      if (!("page" in changes)) next.delete("page"); // đổi bộ lọc thì về trang 1
      return next;
    });
  }

  function commitSalary() {
    const value = salary === "" || salary == null ? "" : String(salary);
    if (value !== filters.salary_min) update({ salary_min: value });
  }

  // Link cũ trỏ tới trang không còn (ít tin hơn) → API trả 404: về trang 1.
  useEffect(() => {
    if (jobs.error?.status === 404 && page > 1) update({ page: "" });
  }, [jobs.error, page]);

  const options = catalog.data ?? { provinces: [], skills: [], workModels: [], currencies: [] };
  const catalogLoading = catalog.loading && !catalog.data;
  const totalPages = jobs.data ? Math.max(1, Math.ceil(jobs.data.count / PAGE_SIZE)) : 1;

  // Các ô lọc nằm cùng một hàng như TopCV, hết chỗ thì xuống dòng.
  const field = { flex: "1 1 150px", minWidth: 0 };
  const iconProps = { size: 18, stroke: 1.5 };

  let content;
  if (jobs.loading) content = <LoadingState />;
  else if (jobs.error) content = <ErrorState error={jobs.error} onRetry={jobs.reload} />;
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
        <Stack gap="sm">
          {jobs.data.results.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </Stack>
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
        p="lg"
        mb="lg"
        style={{
          borderRadius: "var(--mantine-radius-md)",
          background: "linear-gradient(135deg, var(--mantine-color-indigo-9), var(--mantine-color-indigo-6))",
        }}
      >
        <Title order={2} c="white">
          Việc làm
        </Title>
        <Text c="indigo.1" mb="md">
          Tìm việc theo địa điểm, kỹ năng, mức lương và hình thức làm việc.
        </Text>
        <Card padding="md">
          {catalog.error && (
            <Alert color="yellow" icon={<IconAlertCircle />} mb="md">
              Không tải được danh mục tỉnh/thành, kỹ năng. Danh sách vẫn xem được.{" "}
              <Button variant="subtle" size="compact-xs" onClick={catalog.reload}>
                Thử lại
              </Button>
            </Alert>
          )}
          <Group gap="sm" align="flex-start" wrap="wrap">
            <MultiSelect
              aria-label="Kỹ năng"
              leftSection={<IconSearch {...iconProps} />}
              placeholder={filters.skills ? undefined : "Tất cả kỹ năng"}
              data={options.skills}
              value={filters.skills ? filters.skills.split(",") : []}
              onChange={(values) => update({ skills: values.join(",") })}
              disabled={catalogLoading}
              searchable
              clearable
              nothingFoundMessage="Không có kỹ năng này"
              style={{ ...field, flexBasis: 220, flexGrow: 2 }}
            />
            <Select
              aria-label="Tỉnh/thành"
              leftSection={<IconMapPin {...iconProps} />}
              placeholder="Tất cả tỉnh/thành"
              data={options.provinces}
              value={filters.province_code || null}
              onChange={(value) => update({ province_code: value })}
              disabled={catalogLoading}
              searchable
              clearable
              nothingFoundMessage="Không có tỉnh/thành này"
              style={field}
            />
            <Select
              aria-label="Hình thức làm việc"
              leftSection={<IconDeviceLaptop {...iconProps} />}
              placeholder="Tất cả hình thức"
              data={options.workModels}
              value={filters.work_model || null}
              onChange={(value) => update({ work_model: value })}
              disabled={catalogLoading}
              clearable
              style={field}
            />
            <Select
              aria-label="Loại hình"
              leftSection={<IconBriefcase {...iconProps} />}
              placeholder="Tất cả loại hình"
              data={EMPLOYMENT_TYPES}
              value={filters.employment_type || null}
              onChange={(value) => update({ employment_type: value })}
              clearable
              style={field}
            />
            <NumberInput
              aria-label="Lương tối thiểu"
              leftSection={<IconCash {...iconProps} />}
              placeholder="Lương tối thiểu"
              min={0}
              step={1000000}
              thousandSeparator="."
              decimalSeparator=","
              allowNegative={false}
              hideControls
              value={salary}
              onChange={setSalary}
              onBlur={commitSalary}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitSalary();
              }}
              rightSectionWidth={72}
              rightSection={
                <Select
                  aria-label="Tiền tệ"
                  variant="unstyled"
                  size="xs"
                  data={options.currencies.length ? options.currencies : [{ value: DEFAULT_CURRENCY, label: DEFAULT_CURRENCY }]}
                  value={filters.currency || DEFAULT_CURRENCY}
                  onChange={(value) => update({ currency: value === DEFAULT_CURRENCY ? "" : value })}
                  allowDeselect={false}
                  w={72}
                />
              }
              style={{ ...field, flexBasis: 230 }}
            />
            <Button leftSection={<IconSearch size={18} />} onClick={commitSalary}>
              Tìm kiếm
            </Button>
          </Group>
        </Card>
      </Box>

      {showCount && (
        <Text mb="sm" data-testid="job-count">
          Tìm thấy{" "}
          <Text span fw={700} c="indigo">
            {jobs.data.count.toLocaleString("vi-VN")}
          </Text>{" "}
          việc làm phù hợp với yêu cầu của bạn.
        </Text>
      )}
      <Divider mb="sm" />
      <Group gap="lg" mb="md" align="center">
        <Text c="dimmed" size="sm">
          Ưu tiên hiển thị:
        </Text>
        {/* GET /api/jobs chỉ sắp theo tin mới nhất; hai kiểu còn lại chưa có tham số sắp xếp nên khóa lại. */}
        <Radio.Group value="newest" aria-label="Ưu tiên hiển thị">
          <Group gap="lg">
            <Radio value="newest" label="Tin mới nhất" readOnly />
            <Radio value="urgent" label="Cần tuyển gấp" disabled title="Chưa hỗ trợ" />
            <Radio value="salary" label="Lương cao nhất" disabled title="Chưa hỗ trợ" />
          </Group>
        </Radio.Group>
        {hasFilters && (
          <Button
            variant="subtle"
            ml="auto"
            leftSection={<IconFilterOff size={16} />}
            onClick={() => update(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])))}
          >
            Xóa bộ lọc
          </Button>
        )}
      </Group>

      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 8 }}>{content}</Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Box style={{ position: "sticky", top: 76 }}>
            <FeaturedCompanies />
          </Box>
        </Grid.Col>
      </Grid>
    </>
  );
}
