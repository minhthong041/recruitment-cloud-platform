import { Alert, Anchor, Button, Card, Group, MultiSelect, NumberInput, Select, SimpleGrid, Stack, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle } from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { apiGet, apiPatch, apiPost } from "../../api/client.js";
import { ErrorState } from "../../components/ErrorState.jsx";
import { LoadingState } from "../../components/LoadingState.jsx";
import { PageHeader } from "../../components/PageHeader.jsx";
import { RichTextarea } from "../../components/RichTextarea.jsx";
import { useApiData } from "../../hooks/useApiData.js";
import { blankToNull } from "../../utils/format.js";

const MAX_SKILLS = 20;
const EMPLOYMENT_TYPES = [
  { value: "FullTime", label: "Toàn thời gian" },
  { value: "PartTime", label: "Bán thời gian" },
  { value: "Internship", label: "Thực tập" },
];
const WORK_MODEL_LABELS = { onsite: "Tại văn phòng", remote: "Từ xa", hybrid: "Kết hợp" };

function toFormValues(job) {
  return {
    title: job?.title ?? "",
    employment_type: job?.employment_type ?? null,
    work_model: job?.work_model ?? null,
    province_code: job?.province?.code ?? null,
    salary_min: job?.salary_min != null ? Number(job.salary_min) : "",
    salary_max: job?.salary_max != null ? Number(job.salary_max) : "",
    currency: job?.currency ?? null,
    deadline: job?.deadline ?? "",
    skill_ids: (job?.skills ?? []).map((skill) => String(skill.id)),
    description: job?.description ?? "",
    requirements: job?.requirements ?? "",
  };
}

/** Hôm nay (giờ máy) dạng YYYY-MM-DD, dùng làm `min` của ô hạn nộp. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const money = (value) => (value === "" || value == null ? null : String(value));

/**
 * Body POST/PATCH theo docs/openapi/job-service.yaml (JobWritable). Trường tùy chọn bỏ trống gửi null,
 * lương gửi chuỗi số. `status` chỉ kèm khi có (gửi duyệt: "Pending").
 */
export function toJobPayload(values, status) {
  const payload = {
    title: values.title.trim(),
    description: values.description.trim(),
    requirements: values.requirements.trim(),
    employment_type: values.employment_type,
    work_model: values.work_model,
    province_code: values.province_code,
    salary_min: money(values.salary_min),
    salary_max: money(values.salary_max),
    currency: values.currency ?? null,
    deadline: blankToNull(values.deadline),
    skill_ids: values.skill_ids.map(Number),
  };
  if (status) payload.status = status;
  return payload;
}

/** Danh mục (công khai) và, khi sửa, tin của tôi — GET /api/jobs/mine/{id} vì tin Draft không có ở route công khai. */
async function loadFormData(jobId, signal) {
  const [skills, provinces, currencies, workModels, job] = await Promise.all([
    apiGet("/api/jobs/skills", { signal }),
    apiGet("/api/jobs/provinces", { signal }),
    apiGet("/api/jobs/currencies", { signal }),
    apiGet("/api/jobs/work-models", { signal }),
    jobId ? apiGet(`/api/jobs/mine/${jobId}`, { signal }) : null,
  ]);
  // Job Service sao chép tên/logo công ty khi tạo tin và trả 400 nếu chưa có hồ sơ công ty: báo trước khi nhập form.
  // Chỉ 404 mới coi là chưa có; lỗi khác (503...) không chặn, để API quyết định khi gửi.
  let needCompany = false;
  if (!jobId) {
    try {
      await apiGet("/api/users/me/company-profile", { signal });
    } catch (error) {
      needCompany = error.status === 404;
    }
  }
  return { skills, provinces, currencies, workModels, job, needCompany };
}

function JobForm({ catalog, job, needCompany }) {
  const navigate = useNavigate();
  const isEdit = Boolean(job);
  const isDraft = !isEdit || job.status === "Draft";
  const removed = job?.status === "Removed";
  const pending = job?.status === "Pending";
  const closed = pending || removed || job?.status === "Closed";
  const blocked = needCompany && !isEdit;
  const [saving, setSaving] = useState(false);

  const form = useForm({
    initialValues: toFormValues(job),
    validate: {
      title: (v) => (v.trim() ? null : "Nhập tiêu đề."),
      employment_type: (v) => (v ? null : "Chọn loại công việc."),
      work_model: (v) => (v ? null : "Chọn hình thức làm việc."),
      province_code: (v) => (v ? null : "Chọn tỉnh/thành."),
      description: (v) => (v.trim() ? null : "Nhập mô tả công việc."),
      requirements: (v) => (v.trim() ? null : "Nhập yêu cầu."),
      salary_max: (v, values) =>
        v !== "" && values.salary_min !== "" && Number(v) < Number(values.salary_min) ? "Lương tối đa phải lớn hơn hoặc bằng lương tối thiểu." : null,
      currency: (v, values) => (!v && (values.salary_min !== "" || values.salary_max !== "") ? "Chọn đơn vị tiền tệ khi có mức lương." : null),
    },
  });

  /** `status`: "Draft" lưu nháp, "Pending" gửi duyệt. Sửa tin đang tuyển tự gửi duyệt lại. */
  async function save(values, status) {
    if (closed) return;
    setSaving(true);
    try {
      if (isEdit) {
        // API tự chuyển tin đang tuyển về chờ duyệt khi sửa.
        await apiPatch(`/api/jobs/${job.id}`, toJobPayload(values, status === "Pending" ? "Pending" : undefined));
      } else {
        await apiPost("/api/jobs", toJobPayload(values, status));
      }
      notifications.show({ color: "green", message: isDraft && status !== "Pending" ? "Đã lưu nháp." : "Đã gửi tin chờ duyệt." });
      navigate("/employer/jobs");
    } catch (error) {
      if (error.fieldErrors) form.setErrors(error.fieldErrors);
      notifications.show({ color: "red", message: error.message });
      setSaving(false);
    }
  }

  const submitAs = (status) => form.onSubmit((values) => save(values, status));

  const workModelOptions = catalog.workModels.map((m) => ({ value: m.name, label: WORK_MODEL_LABELS[m.name] ?? m.name }));
  const provinceOptions = catalog.provinces.map((p) => ({ value: p.code, label: p.name }));
  const currencyOptions = catalog.currencies.map((c) => ({ value: c.code, label: c.code }));
  const skillOptions = catalog.skills.map((s) => ({ value: String(s.id), label: s.name }));

  return (
    <form onSubmit={submitAs(isDraft ? "Draft" : undefined)} noValidate>
      <Card withBorder padding="lg">
        <Stack maw={760}>
          {blocked && (
            <Alert icon={<IconInfoCircle />} color="yellow" variant="light" title="Chưa có hồ sơ công ty">
              Cần tạo hồ sơ công ty trước khi đăng tin. <Anchor component={Link} to="/employer/company">Tạo hồ sơ công ty</Anchor>
            </Alert>
          )}
          {pending && <Alert>Tin đang chờ duyệt. Muốn sửa, hãy rút tin về nháp ở trang Tin tuyển dụng.</Alert>}
          {isDraft && job?.rejection_reason && <Alert color="red">Lý do từ chối: {job.rejection_reason}</Alert>}
          {job?.status === "Open" && <Alert>Khi lưu, tin sẽ tạm ẩn cho đến khi được duyệt lại.</Alert>}
          {closed && !pending && (
            <Alert icon={<IconInfoCircle />} color="gray" variant="light">
              {removed ? `Tin đã gỡ. Lý do gỡ: ${job.removed_reason}` : "Tin đã đóng nên không sửa được nữa."}
            </Alert>
          )}
          <fieldset disabled={closed} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <Stack>
              <TextInput label="Tiêu đề" withAsterisk maxLength={255} {...form.getInputProps("title")} />
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <Select label="Loại công việc" withAsterisk data={EMPLOYMENT_TYPES} {...form.getInputProps("employment_type")} />
                <Select label="Hình thức làm việc" withAsterisk data={workModelOptions} {...form.getInputProps("work_model")} />
                <Select label="Tỉnh/thành" withAsterisk searchable data={provinceOptions} {...form.getInputProps("province_code")} />
                <TextInput label="Hạn nộp" type="date" min={job?.deadline && job.deadline < today() ? job.deadline : today()} {...form.getInputProps("deadline")} />
              </SimpleGrid>
              <SimpleGrid cols={{ base: 1, sm: 3 }}>
                <NumberInput label="Lương tối thiểu" min={0} decimalScale={2} hideControls thousandSeparator="." decimalSeparator="," {...form.getInputProps("salary_min")} />
                <NumberInput label="Lương tối đa" min={0} decimalScale={2} hideControls thousandSeparator="." decimalSeparator="," {...form.getInputProps("salary_max")} />
                <Select label="Tiền tệ" clearable data={currencyOptions} {...form.getInputProps("currency")} />
              </SimpleGrid>
              <MultiSelect
                label="Kỹ năng"
                searchable
                maxValues={MAX_SKILLS}
                description={`Tối đa ${MAX_SKILLS} kỹ năng.`}
                data={skillOptions}
                {...form.getInputProps("skill_ids")}
              />
              <RichTextarea label="Mô tả công việc" withAsterisk minRows={5} maxRows={16} {...form.getInputProps("description")} />
              <RichTextarea label="Yêu cầu" withAsterisk minRows={4} maxRows={16} {...form.getInputProps("requirements")} />
            </Stack>
          </fieldset>

          <Group justify="flex-end">
            <Button variant="default" onClick={() => navigate("/employer/jobs")} disabled={saving}>
              Hủy
            </Button>
            {!closed && isDraft && (
              <Button type="submit" variant="light" loading={saving} disabled={blocked}>
                Lưu nháp
              </Button>
            )}
            {!closed && isDraft && (
              <Button onClick={submitAs("Pending")} loading={saving} disabled={blocked}>
                Gửi duyệt
              </Button>
            )}
            {!closed && !isDraft && (
              <Button type="submit" loading={saving}>
                Lưu và gửi duyệt lại
              </Button>
            )}
          </Group>
        </Stack>
      </Card>
    </form>
  );
}

export default function JobFormPage() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApiData((signal) => loadFormData(id, signal), [id]);

  let content;
  if (loading) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else content = <JobForm key={id ?? "new"} catalog={data} job={data.job} needCompany={data.needCompany} />;

  return (
    <>
      <PageHeader title={id ? "Sửa tin tuyển dụng" : "Đăng tin mới"} description="Tin chỉ hiển thị công khai sau khi quản trị viên duyệt." />
      {content}
    </>
  );
}
