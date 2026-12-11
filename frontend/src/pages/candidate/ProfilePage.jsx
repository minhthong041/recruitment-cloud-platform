import { Card, Tabs, Tooltip } from "@mantine/core";
import { useSearchParams } from "react-router";
import { apiGet } from "../../api/client.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { AddressesTab } from "./profile/AddressesTab.jsx";
import { ExperiencesTab } from "./profile/ExperiencesTab.jsx";
import { InfoTab } from "./profile/InfoTab.jsx";
import { SkillsTab } from "./profile/SkillsTab.jsx";

/**
 * GET /api/users/me trước (lần đầu User Service tạo bản ghi users, các API /me/* khác mới chạy),
 * rồi tải hồ sơ ứng viên nếu đã có.
 */
async function loadProfile(signal) {
  const me = await apiGet("/api/users/me", { signal });
  const profile = me.has_profile ? await apiGet("/api/users/me/candidate-profile", { signal }) : null;
  return { me, profile };
}

function NeedProfileTab({ value, label, hasProfile }) {
  const tab = (
    <Tabs.Tab value={value} disabled={!hasProfile}>
      {label}
    </Tabs.Tab>
  );
  return hasProfile ? tab : <Tooltip label="Lưu thông tin cá nhân trước">{tab}</Tooltip>;
}

const TABS = new Set(["info", "skills", "experiences", "addresses"]);
const NEED_PROFILE_TABS = new Set(["skills", "experiences"]);

/** Tab mở đầu tiên theo `?tab=` (ví dụ link "Thêm kỹ năng" từ trang Gợi ý); tab cần hồ sơ mà chưa có hồ sơ → "info". */
function initialTab(requested, hasProfile) {
  if (!TABS.has(requested)) return "info";
  return NEED_PROFILE_TABS.has(requested) && !hasProfile ? "info" : requested;
}

export default function ProfilePage() {
  const { data, error, loading, reload, setData } = useApiData(loadProfile);
  const [searchParams] = useSearchParams();

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else {
    const hasProfile = Boolean(data.profile);
    content = (
      <Card withBorder padding="lg">
        <Tabs defaultValue={initialTab(searchParams.get("tab"), hasProfile)} keepMounted={false}>
          <Tabs.List mb="md">
            <Tabs.Tab value="info">Thông tin</Tabs.Tab>
            <NeedProfileTab value="skills" label="Kỹ năng" hasProfile={hasProfile} />
            <NeedProfileTab value="experiences" label="Kinh nghiệm" hasProfile={hasProfile} />
            <Tabs.Tab value="addresses">Địa chỉ</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="info">
            <InfoTab
              email={data.me.email}
              profile={data.profile}
              onSaved={(profile) => setData((prev) => ({ ...prev, profile }))}
            />
          </Tabs.Panel>
          <Tabs.Panel value="skills">
            <SkillsTab />
          </Tabs.Panel>
          <Tabs.Panel value="experiences">
            <ExperiencesTab />
          </Tabs.Panel>
          <Tabs.Panel value="addresses">
            <AddressesTab />
          </Tabs.Panel>
        </Tabs>
      </Card>
    );
  }

  return (
    <>
      <PageHeader title="Hồ sơ của tôi" description="Thông tin cá nhân, kỹ năng, kinh nghiệm và địa chỉ." />
      {content}
    </>
  );
}
