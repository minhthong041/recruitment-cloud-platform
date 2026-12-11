import { Alert, Button, List, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconBulb, IconRefresh } from "@tabler/icons-react";
import { Link } from "react-router";
import { apiGet } from "../../api/client.js";
import { useJobTracking } from "../../api/tracking.js";
import { EmptyState } from "../../components/EmptyState.jsx";
import { ErrorState } from "../../components/ErrorState.jsx";
import { JobCard } from "../../components/JobCard.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { useApiData } from "../../hooks/useApiData.js";

/** Số gợi ý mỗi lần tải (GET /api/recommendations cho phép 1–20). */
export const LIMIT = 12;
export const PROFILE_SKILLS_PATH = "/candidate/profile?tab=skills";

/** Câu giải thích nguồn gợi ý theo `strategy` (docs/openapi/recommendation-service.yaml). */
const STRATEGY_TEXT = {
  history: "Dựa trên những việc bạn đã xem, bấm vào và nộp hồ sơ gần đây.",
  profile: "Dựa trên kỹ năng trong hồ sơ của bạn. Xem thêm vài tin để gợi ý sát với bạn hơn.",
  latest: "Chưa tìm được tin khớp với bạn, đây là các việc mới đăng. Thêm kỹ năng để gợi ý sát hơn.",
};

function AddSkillsButton() {
  return (
    <Button component={Link} to={PROFILE_SKILLS_PATH} variant="light" size="xs">
      Thêm kỹ năng vào hồ sơ
    </Button>
  );
}

function StrategyNote({ strategy }) {
  const text = STRATEGY_TEXT[strategy];
  if (!text) return null;
  return (
    <Alert variant="light" icon={<IconBulb />} mb="md">
      <Stack gap="xs" align="flex-start">
        <Text size="sm">{text}</Text>
        {strategy === "latest" && <AddSkillsButton />}
      </Stack>
    </Alert>
  );
}

/** Trang "Gợi ý cho tôi": thẻ việc làm kèm lý do; bấm thẻ ghi hành vi CLICK với source = recommendation. */
export default function RecommendationsPage() {
  const track = useJobTracking();
  const { data, error, loading, reload } = useApiData(
    (signal) => apiGet("/api/recommendations", { query: { limit: LIMIT }, signal }),
    [],
  );

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (data.items.length === 0) {
    // API chỉ trả rỗng ở strategy `latest`: không còn tin đang mở hoặc ứng viên đã nộp hết.
    content = (
      <EmptyState
        title="Hiện chưa có việc mới để gợi ý"
        description="Quay lại sau hoặc tự tìm thêm việc làm."
        action={
          <Button component={Link} to="/jobs" variant="light">
            Tìm việc làm
          </Button>
        }
      />
    );
  } else {
    content = (
      <>
        <StrategyNote strategy={data.strategy} />
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          {data.items.map(({ job, reasons }) => (
            <Stack key={job.id} gap={6} data-testid="recommendation">
              <JobCard job={job} onClick={() => track(job.id, "CLICK", "recommendation")} />
              {reasons.length > 0 && (
                <List size="sm" c="dimmed" spacing={2} px="xs">
                  {reasons.map((reason) => (
                    <List.Item key={reason}>{reason}</List.Item>
                  ))}
                </List>
              )}
            </Stack>
          ))}
        </SimpleGrid>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Gợi ý cho tôi"
        description="Việc làm phù hợp với kỹ năng và hành vi của bạn."
        actions={
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={reload} disabled={loading}>
            Làm mới
          </Button>
        }
      />
      {content}
    </>
  );
}
