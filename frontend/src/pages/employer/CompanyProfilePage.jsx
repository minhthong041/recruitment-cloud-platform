import { Alert, Avatar, Button, Card, FileButton, Group, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle, IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { apiGet, apiPut } from "../../api/client.js";
import { mediaUrl, UPLOAD_RULES, uploadFile } from "../../api/uploads.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { RichTextarea } from "../../components/RichTextarea.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { notifyProfileSaved, useAvatarChanged } from "../../hooks/useMyAvatar.js";
import { blankToNull } from "../../utils/format.js";

const WEBSITE_RE = /^https?:\/\/\S+$/i;

function toFormValues(profile) {
  return {
    company_name: profile?.company_name ?? "",
    description: profile?.description ?? "",
    website: profile?.website ?? "",
    logo_key: profile?.logo_key ?? null,
  };
}

/** PUT ghi đè toàn bộ hồ sơ: trường tùy chọn bỏ trống gửi null (website là UNIQUE nên không được gửi ""). */
export function toCompanyPayload(values) {
  return {
    company_name: values.company_name.trim(),
    description: blankToNull(values.description),
    website: blankToNull(values.website),
    logo_key: values.logo_key ?? null,
  };
}

/**
 * GET /api/users/me trước (lần đầu User Service tạo bản ghi users, nếu không /me/company-profile trả 404),
 * rồi tải hồ sơ công ty; 404 nghĩa là chưa tạo.
 */
async function loadCompany(signal) {
  await apiGet("/api/users/me", { signal });
  try {
    return await apiGet("/api/users/me/company-profile", { signal });
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

function CompanyForm({ profile, onSaved }) {
  const form = useForm({
    initialValues: toFormValues(profile),
    validate: {
      company_name: (v) => (v.trim() ? null : "Nhập tên công ty."),
      website: (v) => (!v.trim() || WEBSITE_RE.test(v.trim()) ? null : "Website phải bắt đầu bằng http:// hoặc https://."),
    },
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [logoPreview, setLogoPreview] = useState(null);

  // Ảnh vừa đổi từ menu logo đã lưu vào hồ sơ: nhận key mới để lần "Lưu" sau không ghi đè lại key cũ.
  useAvatarChanged(({ key, preview, file }) => {
    form.setFieldValue("logo_key", key);
    form.setFieldError("logo_key", null);
    // blob: của header bị thu hồi khi header đổi ảnh: form tạo URL riêng từ cùng file.
    setLogoPreview(preview?.startsWith("blob:") ? URL.createObjectURL(file) : preview);
  });

  // Giải phóng URL xem trước (blob:) khi chọn ảnh khác hoặc rời trang.
  useEffect(() => {
    if (!logoPreview?.startsWith("blob:")) return undefined;
    return () => URL.revokeObjectURL(logoPreview);
  }, [logoPreview]);

  async function handleLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const { key, publicUrl } = await uploadFile("logo", file);
      form.setFieldValue("logo_key", key);
      // Logo mới chưa lưu vào hồ sơ: xem trước từ file trên máy, không phụ thuộc CloudFront.
      setLogoPreview(publicUrl ?? URL.createObjectURL(file));
      form.setFieldError("logo_key", null);
    } catch (error) {
      form.setFieldError("logo_key", error.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(values) {
    setSaving(true);
    try {
      const saved = await apiPut("/api/users/me/company-profile", toCompanyPayload(values));
      form.setValues(toFormValues(saved));
      form.resetDirty(toFormValues(saved));
      notifications.show({ color: "green", message: "Đã lưu hồ sơ công ty." });
      onSaved(saved);
      notifyProfileSaved(saved);
    } catch (error) {
      if (error.fieldErrors) form.setErrors(error.fieldErrors);
      notifications.show({ color: "red", message: error.message });
    } finally {
      setSaving(false);
    }
  }

  const logoSrc = logoPreview ?? mediaUrl(form.values.logo_key);

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack maw={640}>
        {!profile && (
          <Alert icon={<IconInfoCircle />} color="peacock" variant="light">
            Bạn chưa có hồ sơ công ty. Cần lưu hồ sơ trước khi đăng tin tuyển dụng.
          </Alert>
        )}

        <Group align="center">
          <Avatar src={logoSrc} size={72} radius="md" color="peacock">
            {(form.values.company_name || "?").charAt(0).toUpperCase()}
          </Avatar>
          <Stack gap={4}>
            <FileButton onChange={handleLogo} accept={UPLOAD_RULES.logo.accept.join(",")}>
              {(props) => (
                <Button {...props} variant="light" size="xs" leftSection={<IconUpload size={14} />} loading={uploading}>
                  Chọn logo
                </Button>
              )}
            </FileButton>
            <Text size="xs" c={form.errors.logo_key ? "red" : "dimmed"}>
              {form.errors.logo_key ?? `${UPLOAD_RULES.logo.label}. Bấm “Lưu” để cập nhật.`}
            </Text>
          </Stack>
        </Group>

        <TextInput label="Tên công ty" withAsterisk maxLength={255} {...form.getInputProps("company_name")} />
        <TextInput
          label="Website"
          placeholder="https://congty.vn"
          description="Mỗi website chỉ thuộc một công ty."
          maxLength={255}
          {...form.getInputProps("website")}
        />
        <RichTextarea label="Giới thiệu công ty" minRows={4} maxRows={12} {...form.getInputProps("description")} />

        <Group justify="flex-end">
          <Button type="submit" loading={saving} disabled={uploading}>
            Lưu
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export default function CompanyProfilePage() {
  const { data, error, loading, reload, setData } = useApiData(async (signal) => ({ profile: await loadCompany(signal) }));

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else {
    content = (
      <Card withBorder padding="lg">
        <CompanyForm profile={data.profile} onSaved={(profile) => setData({ profile })} />
      </Card>
    );
  }

  return (
    <>
      <PageHeader title="Hồ sơ công ty của tôi" description="Tên, logo và giới thiệu hiển thị trên các tin tuyển dụng của bạn." />
      {content}
    </>
  );
}
