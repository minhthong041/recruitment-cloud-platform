import { Alert, Avatar, Button, FileButton, Group, NumberInput, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle, IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { apiPut } from "../../../api/client.js";
import { mediaUrl, UPLOAD_RULES, uploadFile } from "../../../api/uploads.js";
import { RichTextarea } from "../../../components/RichTextarea.jsx";
import { notifyProfileSaved, useAvatarChanged } from "../../../hooks/useMyAvatar.js";
import { blankToNull } from "../../../utils/format.js";

const PHONE_RE = /^\+?[0-9]{9,15}$/;

function toFormValues(profile) {
  return {
    full_name: profile?.full_name ?? "",
    phone_number: profile?.phone_number ?? "",
    experience_years: profile?.experience_years ?? "",
    bio: profile?.bio ?? "",
    avatar_key: profile?.avatar_key ?? null,
  };
}

/** PUT ghi đè toàn bộ hồ sơ: trường bỏ trống gửi null (không gửi ""), theo docs/openapi/user-service.yaml. */
export function toProfilePayload(values) {
  return {
    full_name: values.full_name.trim(),
    phone_number: blankToNull(values.phone_number),
    experience_years: values.experience_years === "" ? null : Number(values.experience_years),
    bio: blankToNull(values.bio),
    avatar_key: values.avatar_key ?? null,
  };
}

/** Thông tin cá nhân + avatar. `onSaved(profile)` sau khi lưu thành công. */
export function InfoTab({ email, profile, onSaved }) {
  const form = useForm({
    initialValues: toFormValues(profile),
    validate: {
      full_name: (v) => (v.trim() ? null : "Nhập họ tên."),
      phone_number: (v) => (!v.trim() || PHONE_RE.test(v.trim()) ? null : "Số điện thoại gồm 9–15 chữ số, có thể có dấu +."),
    },
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(null);

  // Ảnh vừa đổi từ menu logo đã lưu vào hồ sơ: nhận key mới để lần "Lưu" sau không ghi đè lại key cũ.
  useAvatarChanged(({ key, preview, file }) => {
    form.setFieldValue("avatar_key", key);
    form.setFieldError("avatar_key", null);
    // blob: của header bị thu hồi khi header đổi ảnh: form tạo URL riêng từ cùng file.
    setAvatarPreview(preview?.startsWith("blob:") ? URL.createObjectURL(file) : preview);
  });

  // Giải phóng URL xem trước (blob:) khi chọn ảnh khác hoặc rời trang.
  useEffect(() => {
    if (!avatarPreview?.startsWith("blob:")) return undefined;
    return () => URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  async function handleAvatar(file) {
    if (!file) return;
    setUploading(true);
    try {
      const { key, publicUrl } = await uploadFile("avatar", file);
      form.setFieldValue("avatar_key", key);
      // Ảnh mới chưa lưu vào hồ sơ: xem trước từ file trên máy, không phụ thuộc CloudFront.
      setAvatarPreview(publicUrl ?? URL.createObjectURL(file));
      form.setFieldError("avatar_key", null);
    } catch (error) {
      form.setFieldError("avatar_key", error.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(values) {
    setSaving(true);
    try {
      const saved = await apiPut("/api/users/me/candidate-profile", toProfilePayload(values));
      form.setValues(toFormValues(saved));
      form.resetDirty(toFormValues(saved));
      notifications.show({ color: "green", message: "Đã lưu thông tin cá nhân." });
      onSaved(saved);
      notifyProfileSaved(saved);
    } catch (error) {
      if (error.fieldErrors) form.setErrors(error.fieldErrors);
      notifications.show({ color: "red", message: error.message });
    } finally {
      setSaving(false);
    }
  }

  const avatarSrc = avatarPreview ?? mediaUrl(form.values.avatar_key);

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack maw={640}>
        {!profile && (
          <Alert icon={<IconInfoCircle />} color="peacock" variant="light">
            Bạn chưa có hồ sơ. Lưu thông tin cá nhân trước để thêm kỹ năng, kinh nghiệm và nộp hồ sơ ứng tuyển.
          </Alert>
        )}

        <Group align="center">
          <Avatar src={avatarSrc} size={72} radius="xl" color="peacock">
            {(form.values.full_name || email || "?").charAt(0).toUpperCase()}
          </Avatar>
          <Stack gap={4}>
            <FileButton onChange={handleAvatar} accept={UPLOAD_RULES.avatar.accept.join(",")}>
              {(props) => (
                <Button {...props} variant="light" size="xs" leftSection={<IconUpload size={14} />} loading={uploading}>
                  Chọn ảnh đại diện
                </Button>
              )}
            </FileButton>
            <Text size="xs" c={form.errors.avatar_key ? "red" : "dimmed"}>
              {form.errors.avatar_key ?? `${UPLOAD_RULES.avatar.label}. Bấm “Lưu” để cập nhật.`}
            </Text>
          </Stack>
        </Group>

        <TextInput label="Email" value={email ?? ""} readOnly description="Email đăng nhập; chia sẻ với nhà tuyển dụng khi bạn nộp hồ sơ." />
        <TextInput label="Họ và tên" withAsterisk maxLength={255} {...form.getInputProps("full_name")} />
        <TextInput
          label="Số điện thoại"
          placeholder="0901234567"
          description="Không chia sẻ với nhà tuyển dụng."
          maxLength={20}
          {...form.getInputProps("phone_number")}
        />
        <NumberInput label="Số năm kinh nghiệm" min={0} max={60} allowDecimal={false} {...form.getInputProps("experience_years")} />
        <RichTextarea label="Giới thiệu bản thân" minRows={3} maxRows={10} {...form.getInputProps("bio")} />

        <Group justify="flex-end">
          <Button type="submit" loading={saving} disabled={uploading}>
            Lưu
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
