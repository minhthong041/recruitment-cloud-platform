import { Avatar, Card, Group, Skeleton, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";
import { apiGet } from "../api/client.js";
import { mediaUrl } from "../api/uploads.js";
import { useApiData } from "../hooks/useApiData.js";

// Chưa có API xếp hạng công ty: lấy các tin mới nhất (công khai, không lọc) rồi đếm theo nhà tuyển dụng.
export const SAMPLE_SIZE = 50;
const TOP = 5;

/** Công ty có nhiều tin nhất trong `jobs` (JobSummary[]); hòa thì giữ thứ tự xuất hiện (tin mới hơn trước). */
export function rankCompanies(jobs, limit = TOP) {
  const byEmployer = new Map();
  for (const job of jobs) {
    const entry = byEmployer.get(job.employer_id) ?? {
      id: job.employer_id,
      name: job.company_name,
      logoKey: job.company_logo_key,
      count: 0,
    };
    entry.count += 1;
    byEmployer.set(job.employer_id, entry);
  }
  return [...byEmployer.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Khung "Công ty nổi bật" bên phải danh sách việc làm. Lỗi hoặc chưa có tin thì ẩn, không ảnh hưởng danh sách. */
export function FeaturedCompanies() {
  const { data, loading, error } = useApiData(
    (signal) => apiGet("/api/jobs", { query: { page_size: SAMPLE_SIZE }, signal }),
    [],
  );
  const companies = data ? rankCompanies(data.results) : [];
  if (error || (!loading && companies.length === 0)) return null;

  return (
    <Stack gap="sm" component="aside" aria-label="Công ty nổi bật">
      <div>
        <Title order={4}>Công ty nổi bật</Title>
        <Text size="xs" c="dimmed">
          Đang đăng nhiều tin nhất trong {SAMPLE_SIZE} tin mới nhất
        </Text>
      </div>
      {loading
        ? Array.from({ length: TOP }, (_, i) => <Skeleton key={i} height={72} />)
        : companies.map((company) => (
            <Card key={company.id} withBorder padding="sm" component={Link} to={`/companies/${company.id}`}>
              <Group wrap="nowrap" gap="sm">
                <Avatar
                  src={mediaUrl(company.logoKey)}
                  name={company.name}
                  color="initials"
                  radius="md"
                  size={48}
                  style={{ flexShrink: 0 }}
                />
                <Stack gap={2} style={{ minWidth: 0 }}>
                  <Text fw={600} size="sm" lineClamp={2}>
                    {company.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {company.count} tin tuyển dụng
                  </Text>
                </Stack>
              </Group>
            </Card>
          ))}
    </Stack>
  );
}
