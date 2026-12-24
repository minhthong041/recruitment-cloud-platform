import { Alert, Anchor, Button, Card, Group, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { isEmail, useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconAlertCircle, IconInfoCircle } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { PASSWORD_RE, PASSWORD_RULE, PASSWORD_WEAK } from "../auth/password.js";
import { targetAfterLogin } from "../auth/redirect.js";
import { PageHeader } from "../components/PageHeader.jsx";
import { COGNITO_NOT_CONFIGURED } from "./LoginPage.jsx";

function ErrorAlert({ message, children }) {
  if (!message) return null;
  return (
    <Alert color="red" icon={<IconAlertCircle />}>
      {message}
      {children}
    </Alert>
  );
}

function BackToLogin() {
  const location = useLocation();
  return (
    <Text size="sm" ta="center">
      <Anchor component={Link} to="/login" state={{ from: location.state?.from }}>
        Quay lại đăng nhập
      </Anchor>
    </Text>
  );
}

function RequestForm({ initialEmail, onSent }) {
  const { requestPasswordReset } = useAuth();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm({
    initialValues: { email: initialEmail },
    validate: { email: isEmail("Email không hợp lệ.") },
  });

  async function handleSubmit({ email }) {
    const trimmed = email.trim();
    setError(null);
    setUnconfirmedEmail(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(trimmed);
      onSent(trimmed);
    } catch (err) {
      setError(err.message);
      if (err.code === "InvalidParameterException") {
        setUnconfirmedEmail(trimmed);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        <Text size="sm">Nhập email đã đăng ký, hệ thống sẽ gửi mã để đặt lại mật khẩu.</Text>
        <ErrorAlert message={error}>
          {unconfirmedEmail && (
            <Text size="sm" mt={4}>
              <Anchor
                component={Link}
                to="/register"
                state={{ confirmEmail: unconfirmedEmail, from: location.state?.from }}
              >
                Đi tới xác nhận email
              </Anchor>
            </Text>
          )}
        </ErrorAlert>
        <TextInput label="Email" type="email" autoComplete="email" required {...form.getInputProps("email")} />
        <Button type="submit" loading={submitting}>
          Gửi mã
        </Button>
        <BackToLogin />
      </Stack>
    </form>
  );
}

function ResetForm({ email, onBack }) {
  const { requestPasswordReset, confirmPasswordReset } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const form = useForm({
    initialValues: { code: "", password: "", confirm: "" },
    validate: {
      code: (value) => (/^\d{6}$/.test(value.trim()) ? null : "Mã xác nhận gồm 6 chữ số."),
      password: (value) => (PASSWORD_RE.test(value) ? null : PASSWORD_WEAK),
      confirm: (value, values) => (value === values.password ? null : "Mật khẩu nhập lại không khớp."),
    },
  });

  async function handleSubmit({ code, password }) {
    setError(null);
    setSubmitting(true);
    try {
      await confirmPasswordReset(email, code.trim(), password);
      notifications.show({ color: "green", message: "Đã đặt lại mật khẩu, vui lòng đăng nhập bằng mật khẩu mới." });
      navigate("/login", { replace: true, state: { from: location.state?.from } });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setResending(true);
    try {
      await requestPasswordReset(email);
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
          Nếu <b>{email}</b> đã đăng ký và xác nhận, mã đặt lại mật khẩu đã được gửi tới hộp thư (cả mục Spam). Mã có
          hiệu lực trong 1 giờ.
        </Text>
        <ErrorAlert message={error} />
        <TextInput
          label="Mã xác nhận"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          {...form.getInputProps("code")}
          onChange={(event) => form.setFieldValue("code", event.currentTarget.value.replace(/\s+/g, "").slice(0, 6))}
        />
        <PasswordInput
          label="Mật khẩu mới"
          description={PASSWORD_RULE}
          autoComplete="new-password"
          required
          {...form.getInputProps("password")}
        />
        <PasswordInput
          label="Nhập lại mật khẩu mới"
          autoComplete="new-password"
          required
          {...form.getInputProps("confirm")}
        />
        <Button type="submit" loading={submitting}>
          Đặt lại mật khẩu
        </Button>
        <Group justify="space-between">
          <Anchor component="button" type="button" size="sm" onClick={onBack}>
            Dùng email khác
          </Anchor>
          <Button variant="subtle" size="compact-sm" loading={resending} onClick={handleResend}>
            Gửi lại mã
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export default function ForgotPasswordPage() {
  const { isMock, cognitoReady, isAuthenticated, role, logout } = useAuth();
  const location = useLocation();
  const [draftEmail, setDraftEmail] = useState(() => location.state?.email ?? "");
  const [sentEmail, setSentEmail] = useState(null);
  // Từ trang Đổi mật khẩu ("quên mật khẩu hiện tại"): đăng xuất ở đây rồi hiện form, không đẩy về trang khác.
  const signingOut = isAuthenticated && Boolean(location.state?.signOut);

  const navigate = useNavigate();
  useEffect(() => {
    if (!signingOut) return;
    logout();
    // Bỏ cờ khỏi lịch sử: đăng nhập lại rồi bấm Back về đây thì không bị đăng xuất lần nữa.
    navigate(location.pathname, { replace: true, state: { ...location.state, signOut: undefined } });
  }, [signingOut, logout, navigate, location.pathname, location.state]);

  if (signingOut) return null;
  if (isAuthenticated) {
    return <Navigate to={targetAfterLogin(location.state?.from, role)} replace />;
  }

  let content;
  if (isMock) {
    content = (
      <Stack>
        <Alert icon={<IconInfoCircle />} color="yellow">
          Chế độ thử (chưa kết nối Cognito) không có chức năng đặt lại mật khẩu.
        </Alert>
        <BackToLogin />
      </Stack>
    );
  } else if (!cognitoReady) {
    content = (
      <Alert icon={<IconInfoCircle />} color="yellow">
        {COGNITO_NOT_CONFIGURED}
      </Alert>
    );
  } else if (sentEmail) {
    content = <ResetForm email={sentEmail} onBack={() => setSentEmail(null)} />;
  } else {
    content = (
      <RequestForm
        initialEmail={draftEmail}
        onSent={(value) => {
          setDraftEmail(value);
          setSentEmail(value);
        }}
      />
    );
  }

  return (
    <>
      <PageHeader title="Quên mật khẩu" description="Đặt lại mật khẩu bằng mã gửi qua email." />
      <Card withBorder padding="xl" maw={480}>
        {content}
      </Card>
    </>
  );
}
