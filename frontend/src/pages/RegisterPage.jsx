import { Alert, Anchor, Button, Card, Group, PasswordInput, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { isEmail, useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconAlertCircle, IconInfoCircle } from "@tabler/icons-react";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLE_LABELS, ROLES } from "../auth/mode.js";
import { targetAfterLogin } from "../auth/redirect.js";
import { PageHeader } from "../components/PageHeader.jsx";
import { COGNITO_NOT_CONFIGURED } from "./LoginPage.jsx";

// Chính sách mật khẩu của User Pool (infra/terraform/modules/auth): ≥ 8 ký tự, chữ thường, chữ hoa, số.
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const PASSWORD_RULE = "Tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.";
const PASSWORD_WEAK = "Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.";
const ROLE_OPTIONS = [ROLES.CANDIDATE, ROLES.EMPLOYER].map((value) => ({ value, label: ROLE_LABELS[value] }));

function ErrorAlert({ message }) {
  if (!message) return null;
  return (
    <Alert color="red" icon={<IconAlertCircle />}>
      {message}
    </Alert>
  );
}

function SignUpForm({ onRegistered }) {
  const { signUp } = useAuth();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm({
    initialValues: { role: ROLES.CANDIDATE, email: "", password: "", confirm: "" },
    validate: {
      email: isEmail("Email không hợp lệ."),
      password: (value) => (PASSWORD_RE.test(value) ? null : PASSWORD_WEAK),
      confirm: (value, values) => (value === values.password ? null : "Mật khẩu nhập lại không khớp."),
    },
  });

  async function handleSubmit({ role, email, password }) {
    setError(null);
    setSubmitting(true);
    try {
      await signUp({ email: email.trim(), password, role });
      onRegistered(email.trim());
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        <ErrorAlert message={error} />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Bạn là
          </Text>
          <SegmentedControl fullWidth data={ROLE_OPTIONS} {...form.getInputProps("role")} />
          <Text size="xs" c="dimmed" mt={4}>
            Vai trò không đổi được sau khi đăng ký.
          </Text>
        </div>
        <TextInput label="Email" type="email" autoComplete="email" required {...form.getInputProps("email")} />
        <PasswordInput
          label="Mật khẩu"
          description={PASSWORD_RULE}
          autoComplete="new-password"
          required
          {...form.getInputProps("password")}
        />
        <PasswordInput
          label="Nhập lại mật khẩu"
          autoComplete="new-password"
          required
          {...form.getInputProps("confirm")}
        />
        <Button type="submit" loading={submitting}>
          Đăng ký
        </Button>
        <Text size="sm" ta="center">
          <Anchor component={Link} to="/login">
            Đã có tài khoản? Đăng nhập
          </Anchor>
        </Text>
      </Stack>
    </form>
  );
}

function ConfirmForm({ email }) {
  const { confirmSignUp, resendCode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const form = useForm({
    initialValues: { code: "" },
    validate: { code: (value) => (/^\d{6}$/.test(value.trim()) ? null : "Mã xác nhận gồm 6 chữ số.") },
  });

  async function handleSubmit({ code }) {
    setError(null);
    setSubmitting(true);
    try {
      const { signedIn } = await confirmSignUp(email, code.trim());
      // Tự đăng nhập được: RegisterPage chuyển trang (nhánh isAuthenticated). Không được: đăng nhập bằng tay.
      if (!signedIn) {
        notifications.show({ color: "green", message: "Đã xác nhận email, vui lòng đăng nhập." });
        navigate("/login", { replace: true, state: { from: location.state?.from } });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setResending(true);
    try {
      await resendCode(email);
      notifications.show({ color: "green", message: "Đã gửi lại mã." });
    } catch (err) {
      setError(err.message);
    } finally {
      setResending(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        <Text size="sm">
          Đã gửi mã xác nhận tới <b>{email}</b>. Kiểm tra hộp thư (cả mục Spam) và nhập mã để hoàn tất đăng ký.
        </Text>
        <ErrorAlert message={error} />
        <TextInput
          label="Mã xác nhận"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          {...form.getInputProps("code")}
        />
        <Group grow>
          <Button variant="default" onClick={handleResend} loading={resending}>
            Gửi lại mã
          </Button>
          <Button type="submit" loading={submitting}>
            Xác nhận
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export default function RegisterPage() {
  const { isMock, cognitoReady, isAuthenticated, role } = useAuth();
  const location = useLocation();
  // Mở từ LoginPage khi tài khoản chưa xác nhận: vào thẳng bước nhập mã.
  const [confirmEmail, setConfirmEmail] = useState(location.state?.confirmEmail ?? null);

  if (isAuthenticated) {
    return <Navigate to={targetAfterLogin(location.state?.from, role)} replace />;
  }

  let content;
  if (isMock) {
    content = (
      <Alert icon={<IconInfoCircle />}>
        Chế độ thử không cần đăng ký, dùng nút Vào thử ở{" "}
        <Anchor component={Link} to="/login" inherit>
          trang đăng nhập
        </Anchor>
        .
      </Alert>
    );
  } else if (!cognitoReady) {
    content = (
      <Alert icon={<IconInfoCircle />} color="yellow">
        {COGNITO_NOT_CONFIGURED}
      </Alert>
    );
  } else if (confirmEmail) {
    content = <ConfirmForm email={confirmEmail} />;
  } else {
    content = <SignUpForm onRegistered={setConfirmEmail} />;
  }

  return (
    <>
      <PageHeader
        title={confirmEmail ? "Xác nhận email" : "Đăng ký"}
        description="Tạo tài khoản ứng viên hoặc nhà tuyển dụng bằng email."
      />
      <Card withBorder padding="xl" maw={480}>
        {content}
      </Card>
    </>
  );
}
