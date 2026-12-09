import { Avatar, Card, Group, SimpleGrid, Skeleton, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";
import { apiGet } from "../api/client.js";
import { mediaUrl } from "../api/uploads.js";
import { useApiData } from "../hooks/useApiData.js";

// Chưa có API xếp hạng công ty: lấy các tin mới nhất (công khai, không lọc) rồi đếm theo nhà tuyển dụng.
export const SAMPLE_SIZE = 50;
const TOP = 3;

/**
 * 50 tin mới nhất, không lọc: dùng cho dải công ty và dòng "N việc làm đang tuyển" (`data.count` là tổng số tin).
 * Gọi một lần ở HomePage rồi truyền xuống.
 */
export function useLatestJobs() {
  return useApiData((signal) => apiGet("/api/jobs", { query: { page_size: SAMPLE_SIZE }, signal }), []);
}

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

/** Dải ngang "Công ty đang tuyển nhiều" dưới khối tìm kiếm. Lỗi hoặc chưa có tin thì ẩn, không ảnh hưởng danh sách. */
export function FeaturedCompanies({ latest }) {
  const { data, loading, error } = latest;
  const companies = data ? rankCompanies(data.results) : [];
  if (error || (!loading && companies.length === 0)) return null;

  return (
    <Stack gap="xs" component="section" aria-label="Công ty đang tuyển nhiều" mb="lg">
      <Title order={5}>Công ty đang tuyển nhiều</Title>
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
        {loading
          ? Array.from({ length: TOP }, (_, i) => <Skeleton key={i} height={62} radius="md" />)
          : companies.map((company) => (
              <Card key={company.id} withBorder padding="sm" radius="md" component={Link} to={`/companies/${company.id}`}>
                <Group wrap="nowrap" gap="sm">
                  <Avatar
                    src={mediaUrl(company.logoKey)}
                    name={company.name}
                    color="initials"
                    radius="md"
                    size={40}
                    style={{ flexShrink: 0 }}
                  />
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text fw={600} size="sm" lineClamp={1}>
                      {company.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {company.count} việc làm
                    </Text>
                  </Stack>
                </Group>
              </Card>
            ))}
      </SimpleGrid>
    </Stack>
  );
}
