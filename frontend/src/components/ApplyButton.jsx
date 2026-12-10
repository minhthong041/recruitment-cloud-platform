import { Alert, Anchor, Button, Checkbox, FileInput, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconAlertCircle, IconCheck, IconFileTypePdf, IconSend } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { apiGet, apiPost } from "../api/client.js";
import { trackJobEvent } from "../api/tracking.js";
import { UPLOAD_RULES, uploadFile, validateUpload } from "../api/uploads.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";
import { useApiData } from "../hooks/useApiData.js";
import { blankToNull } from "../utils/format.js";

const COVER_LETTER_MAX = 5000;

// Lỗi nghiệp vụ 400 của POST /api/applications (application-service, routers/applications.py) chỉ có `detail`,
// nên nhận diện theo nội dung: "Bạn cần tạo hồ sơ ứng viên trước khi nộp.", "CV không hợp lệ, hãy upload lại.",
// "Không tìm thấy file CV, hãy upload lại.".
function needsProfile(error) {
  return error?.status === 400 && !error.fieldErrors && /hồ sơ ứng viên/i.test(error.message);
}

function badCv(error) {
  return error?.status === 400 && !error.fieldErrors && /\bCV\b/.test(error.message);
}

function ApplyForm({ jobId, onApplied, onCancel }) {
  const form = useForm({
    initialValues: { cv: null, cover_letter: "", consent: false },
    validate: {
      cv: (file) => validateUpload("cv", file),
      cover_letter: (v) => (v.length > COVER_LETTER_MAX ? `Tối đa ${COVER_LETTER_MAX} ký tự.` : null),
      consent: (v) => (v ? null : "Cần đồng ý chia sẻ email để nộp hồ sơ."),
    },
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  // CV đã upload cho file đang chọn: nộp lại sau lỗi (503, mất mạng) không phải upload lần nữa.
  const uploaded = useRef({ file: null, key: null });

  async function handleSubmit(values) {
    setSubmitting(true);
    setError(null);
    try {
      if (uploaded.current.file !== values.cv) {
        const { key } = await uploadFile("cv", values.cv);
        uploaded.current = { file: values.cv, key };
      }
      const application = await apiPost("/api/applications", {
        job_id: jobId,
        cv_key: uploaded.current.key,
        cover_letter: blankToNull(values.cover_letter),
      });
      notifications.show({ color: "green", message: "Đã nộp hồ sơ." });
      trackJobEvent(jobId, "APPLY", "job_detail");
      onApplied(application);
    } catch (err) {
      if (err.status === 409) {
        notifications.show({ color: "yellow", message: err.message });
        onApplied(null);
        return;
      }
      if (err.fieldErrors) {
        // Lỗi của file trước khi upload hoặc cv_key do server từ chối: hiện dưới ô chọn CV.
        const { file, cv_key, ...rest } = err.fieldErrors;
        form.setErrors({ ...rest, cv: file ?? cv_key });
        if (cv_key) uploaded.current = { file: null, key: null };
      } else if (badCv(err)) {
        // Server không thấy file CV: lần nộp sau upload lại.
        uploaded.current = { file: null, key: null };
        form.setFieldError("cv", err.message);
        return;
      }
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
      <Stack>
        {error && !error.fieldErrors && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error.message}
            {needsProfile(error) && (
              <>
                {" "}
                <Anchor component={Link} to="/candidate/profile" size="sm">
                  Cập nhật hồ sơ
                </Anchor>
              </>
            )}
          </Alert>
        )}
        <FileInput
          label="CV"
          description={UPLOAD_RULES.cv.label}
          placeholder="Chọn file CV"
          accept={UPLOAD_RULES.cv.accept.join(",")}
          leftSection={<IconFileTypePdf size={16} />}
          withAsterisk
          clearable
          {...form.getInputProps("cv")}
        />
        <Textarea
          label="Thư giới thiệu"
          placeholder="Vài dòng giới thiệu bản thân và lý do ứng tuyển (không bắt buộc)"
          autosize
          minRows={4}
          maxRows={10}
          description={`${form.values.cover_letter.length}/${COVER_LETTER_MAX} ký tự`}
          {...form.getInputProps("cover_letter")}
        />
        <Checkbox
          label="Tôi đồng ý chia sẻ email và CV với nhà tuyển dụng của tin này. Số điện thoại không được chia sẻ."
          {...form.getInputProps("consent", { type: "checkbox" })}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel} disabled={submitting}>
            Hủy
          </Button>
          <Button type="submit" loading={submitting} leftSection={<IconSend size={16} />}>
            Nộp hồ sơ
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Nút "Nộp hồ sơ" cho trang chi tiết tin (`/jobs/:id`).
 * - Khách: về /login rồi quay lại trang này.
 * - Nhà tuyển dụng: không hiện.
 * - Ứng viên: đã nộp thì hiện "Đã nộp hồ sơ" (GET /api/applications/mine?job_id=); chưa thì mở form.
 * `disabled` dùng khi tin không còn nhận hồ sơ (trang chi tiết biết status/deadline của tin).
 * `size`, `fullWidth` chuyển thẳng cho nút (trang chi tiết dùng nút lớn, rộng hết khối).
 */
export function ApplyButton({ jobId, disabled = false, size, fullWidth }) {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isCandidate = isAuthenticated && role === ROLES.CANDIDATE;
  const [opened, setOpened] = useState(false);
  const buttonProps = { size, fullWidth };

  const applied = useApiData(
    (signal) =>
      isCandidate
        ? apiGet("/api/applications/mine", { query: { job_id: jobId, page_size: 1 }, signal }).then((page) => page.count > 0)
        : Promise.resolve(false),
    [isCandidate, jobId],
  );

  if (isAuthenticated && !isCandidate) return null;

  if (!isAuthenticated) {
    return (
      <Button {...buttonProps} leftSection={<IconSend size={16} />} onClick={() => navigate("/login", { state: { from: location } })}>
        Đăng nhập để nộp hồ sơ
      </Button>
    );
  }

  if (applied.data) {
    return (
      <Group gap="xs" grow={fullWidth}>
        <Button {...buttonProps} variant="light" color="green" leftSection={<IconCheck size={16} />} component={Link} to="/candidate/applications">
          Đã nộp hồ sơ
        </Button>
      </Group>
    );
  }

  return (
    <>
      {/* Lỗi khi kiểm tra "đã nộp chưa" không chặn nộp: server vẫn trả 409 nếu nộp trùng. */}
      <Button {...buttonProps} leftSection={<IconSend size={16} />} onClick={() => setOpened(true)} disabled={disabled} loading={applied.loading}>
        Nộp hồ sơ
      </Button>
      <Modal opened={opened} onClose={() => setOpened(false)} title="Nộp hồ sơ" size="lg" centered>
        {opened && (
          <>
            <Text size="sm" c="dimmed" mb="md">
              Hồ sơ gồm thông tin trong “Hồ sơ của tôi”, CV và thư giới thiệu dưới đây.
            </Text>
            <ApplyForm
              jobId={jobId}
              onApplied={() => {
                setOpened(false);
                applied.setData(true);
              }}
              onCancel={() => setOpened(false)}
            />
          </>
        )}
      </Modal>
    </>
  );
}
