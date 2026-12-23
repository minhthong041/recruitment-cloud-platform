import { Alert, Anchor, Button, Card, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconBriefcase, IconInfoCircle, IconShield, IconUser } from "@tabler/icons-react";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { targetAfterLogin } from "../auth/redirect.js";
import { PageHeader } from "../components/PageHeader.jsx";

export const COGNITO_NOT_CONFIGURED = "Chưa cấu hình Cognito (VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID).";

function MockLogin() {
  const { loginAs } = useAuth();
  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Chế độ thử (chưa kết nối Cognito): chọn vai trò để xem các trang.
      </Text>
      <Button leftSection={<IconUser size={18} />} onClick={() => loginAs(ROLES.CANDIDATE)}>
        Vào thử: Ứng viên
      </Button>
      <Button variant="light" leftSection={<IconBriefcase size={18} />} onClick={() => loginAs(ROLES.EMPLOYER)}>
        Vào thử: Nhà tuyển dụng
      </Button>
      <Button variant="light" leftSection={<IconShield size={18} />} onClick={() => loginAs(ROLES.ADMIN)}>
        Vào thử: Quản trị viên
      </Button>
    </Stack>
  );
}

function CognitoLogin() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm({
    initialValues: { email: "", password: "" },
    validate: {
      email: isEmail("Email không hợp lệ."),
      password: isNotEmpty("Nhập mật khẩu."),
    },
  });

  async function handleSubmit({ email, password }) {
    setError(null);
    setSubmitting(true);
    try {
      const status = await signIn(email.trim(), password);
      // Thành công: AuthProvider có user, LoginPage tự chuyển trang (nhánh isAuthenticated).
      if (status === "confirmSignUp") {
        navigate("/register", { state: { confirmEmail: email.trim(), from: location.state?.from } });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <TextInput label="Email" type="email" autoComplete="email" required {...form.getInputProps("email")} />
        <PasswordInput label="Mật khẩu" autoComplete="current-password" required {...form.getInputProps("password")} />
        <Anchor
          component={Link}
          to="/forgot-password"
          state={{ email: form.values.email.trim(), from: location.state?.from }}
          size="sm"
          ta="right"
          mt={-8}
        >
          Quên mật khẩu?
        </Anchor>
        <Button type="submit" loading={submitting}>
          Đăng nhập
        </Button>
        <Text size="sm" ta="center">
          <Anchor component={Link} to="/register" state={{ from: location.state?.from }}>
            Chưa có tài khoản? Đăng ký
          </Anchor>
        </Text>
      </Stack>
    </form>
  );
}

export default function LoginPage() {
  const { isMock, cognitoReady, isAuthenticated, role } = useAuth();
  const location = useLocation();

  // Đã đăng nhập (vừa đăng nhập xong hoặc mở /login khi còn phiên): chuyển đi luôn.
  if (isAuthenticated) {
    return <Navigate to={targetAfterLogin(location.state?.from, role)} replace />;
  }

  let content;
  if (isMock) content = <MockLogin />;
  else if (!cognitoReady) {
    content = (
      <Alert icon={<IconInfoCircle />} color="yellow">
        {COGNITO_NOT_CONFIGURED}
      </Alert>
    );
  } else content = <CognitoLogin />;

  return (
    <>
      <PageHeader title="Đăng nhập" description="Đăng nhập bằng email và mật khẩu." />
      <Card withBorder padding="xl" maw={480}>
        {content}
      </Card>
    </>
  );
}
