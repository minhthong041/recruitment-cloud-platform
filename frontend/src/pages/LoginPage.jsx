import { Alert, Button, Card, Stack, Text } from "@mantine/core";
import { IconBriefcase, IconInfoCircle, IconUser } from "@tabler/icons-react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { PageHeader } from "../components/PageHeader.jsx";

const DEFAULT_PATHS = {
  [ROLES.CANDIDATE]: "/candidate/profile",
  [ROLES.EMPLOYER]: "/employer/jobs",
};

/** Trang quay lại sau đăng nhập: giữ cả ?query và #hash; bỏ qua nếu trang đó thuộc vai trò khác. */
function targetAfterLogin(from, role) {
  const area = from?.pathname?.match(/^\/(candidate|employer)(\/|$)/)?.[1];
  if (!from || (area && area !== role)) return DEFAULT_PATHS[role] ?? "/";
  return `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`;
}

export default function LoginPage() {
  const { isMock, loginAs, isAuthenticated, role } = useAuth();
  const location = useLocation();

  // Đã đăng nhập (vừa bấm "Vào thử" hoặc mở /login khi còn phiên): chuyển đi luôn.
  if (isAuthenticated) {
    return <Navigate to={targetAfterLogin(location.state?.from, role)} replace />;
  }

  return (
    <>
      <PageHeader title="Đăng nhập" description="Đăng nhập bằng email và mật khẩu." />
      <Card withBorder padding="xl" maw={480}>
        {isMock ? (
          <Stack>
            <Text size="sm" c="dimmed">
              Chế độ thử (chưa kết nối Cognito): chọn vai trò để xem các trang.
            </Text>
            <Button leftSection={<IconUser size={18} />} onClick={() => loginAs(ROLES.CANDIDATE)}>
              Vào thử: Ứng viên
            </Button>
            <Button
              variant="light"
              leftSection={<IconBriefcase size={18} />}
              onClick={() => loginAs(ROLES.EMPLOYER)}
            >
              Vào thử: Nhà tuyển dụng
            </Button>
          </Stack>
        ) : (
          <Alert icon={<IconInfoCircle />} title="Chưa kết nối Cognito (Đợt 2)">
            Đăng nhập thật sẽ có ở Đợt 2.
          </Alert>
        )}
      </Card>
    </>
  );
}
