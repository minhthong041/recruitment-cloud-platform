import { Alert, Anchor, Button, Card, PasswordInput, Stack, Text } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconAlertCircle, IconInfoCircle } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { PASSWORD_RE, PASSWORD_RULE, PASSWORD_WEAK } from "../auth/password.js";
import { PageHeader } from "../components/PageHeader.jsx";
import { COGNITO_NOT_CONFIGURED } from "./LoginPage.jsx";

const EMPTY = { current: "", password: "", confirm: "" };

function ChangePasswordForm() {
  const { changePassword, user } = useAuth();
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm({
    initialValues: EMPTY,
    validate: {
      current: (value) => (value ? null : "Nhập mật khẩu hiện tại."),
      password: (value, values) => {
        if (!PASSWORD_RE.test(value)) return PASSWORD_WEAK;
        return value === values.current ? "Mật khẩu mới phải khác mật khẩu hiện tại." : null;
      },
      confirm: (value, values) => (value === values.password ? null : "Mật khẩu nhập lại không khớp."),
    },
  });

  async function handleSubmit({ current, password }) {
    setError(null);
    setSubmitting(true);
    try {
      await changePassword(current, password);
      form.reset();
      notifications.show({ color: "green", message: "Đã đổi mật khẩu. Lần đăng nhập sau hãy dùng mật khẩu mới." });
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
        <PasswordInput
          label="Mật khẩu hiện tại"
          autoComplete="current-password"
          required
          {...form.getInputProps("current")}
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
          Đổi mật khẩu
        </Button>
        <Text size="sm" ta="center">
          Quên mật khẩu hiện tại?{" "}
          {/* Trang quên mật khẩu chỉ dành cho khách: signOut báo trang đó đăng xuất trước, email điền sẵn. */}
          <Anchor component={Link} to="/forgot-password" state={{ email: user?.email ?? "", signOut: true }} inherit>
            Đăng xuất và đặt lại qua email
          </Anchor>
        </Text>
      </Stack>
    </form>
  );
}

export default function ChangePasswordPage() {
  const { isMock, cognitoReady } = useAuth();

  let content;
  if (isMock) {
    content = (
      <Alert icon={<IconInfoCircle />} color="yellow">
        Chế độ thử (chưa kết nối Cognito) không có chức năng đổi mật khẩu.
      </Alert>
    );
  } else if (!cognitoReady) {
    content = (
      <Alert icon={<IconInfoCircle />} color="yellow">
        {COGNITO_NOT_CONFIGURED}
      </Alert>
    );
  } else {
    content = <ChangePasswordForm />;
  }

  return (
    <>
      <PageHeader title="Đổi mật khẩu" description="Đổi mật khẩu đăng nhập của tài khoản." />
      <Card withBorder padding="xl" maw={480}>
        {content}
      </Card>
    </>
  );
}
