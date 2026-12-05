import { Alert, Button, Card, Stack, Text } from "@mantine/core";
import { IconBriefcase, IconInfoCircle, IconUser } from "@tabler/icons-react";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { PageHeader } from "../components/PageHeader.jsx";

const DEFAULT_PATHS = {
  [ROLES.CANDIDATE]: "/candidate/profile",
  [ROLES.EMPLOYER]: "/employer/jobs",
};

export default function LoginPage() {
  const { isMock, loginAs } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  function enterAs(role) {
    loginAs(role);
    navigate(location.state?.from?.pathname ?? DEFAULT_PATHS[role], { replace: true });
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
            <Button leftSection={<IconUser size={18} />} onClick={() => enterAs(ROLES.CANDIDATE)}>
              Vào thử: Ứng viên
            </Button>
            <Button
              variant="light"
              leftSection={<IconBriefcase size={18} />}
              onClick={() => enterAs(ROLES.EMPLOYER)}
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
