// Load test POST /api/applications (cần token ứng viên, ghi dữ liệu thật). Cách chạy và lưu ý: docs/load-test.md.
import http from "k6/http";
import exec from "k6/execution";
import { check } from "k6";
import { Rate } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "").replace(/\/+$/, "");
const TOKEN = (__ENV.ID_TOKEN || "").trim();
const COUNT = Number(__ENV.COUNT || 50);
const RPS = Number(__ENV.RPS || 1);

const throttled = new Rate("throttled");

// Chỉ nộp vào tin của nhà tuyển dụng mẫu (EMPLOYERS trong jobs/demo_data.py). Email của họ là địa chỉ không có thật;
// nộp vào tin của người dùng thật thì họ sẽ nhận email.
const DEMO_EMPLOYERS = [1, 2, 3, 4, 5, 6, 7].map((n) => `5eed0000-0000-4000-8000-0000000000e${n}`);

const CV = "%PDF-1.4\n% CV mau cho load test\n%%EOF\n";

const params = (name) => ({
  headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  tags: { name },
  timeout: "30s",
});

export const options = {
  scenarios: {
    submit: {
      executor: "constant-arrival-rate",
      rate: RPS,
      timeUnit: "1s",
      duration: `${Math.ceil(COUNT / RPS)}s`,
      preAllocatedVUs: 10,
      maxVUs: 50,
    },
  },
  thresholds: {
    // Chỉ tính request nộp hồ sơ, không tính các request chuẩn bị trong setup().
    "http_req_failed{name:submit}": ["rate<0.01"],
    "http_req_duration{name:submit}": ["p(95)<2000"],
    throttled: ["rate==0"],
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

function getJson(path) {
  const res = http.get(`${BASE_URL}${path}`, params("setup"));
  if (res.status === 401) throw new Error("401: ID token sai hoặc đã hết hạn (60 phút), hãy lấy lại.");
  if (res.status === 403) throw new Error("403: tài khoản phải là ứng viên.");
  if (res.status !== 200) throw new Error(`GET ${path} trả ${res.status}: service đã bật chưa?`);
  return res.json();
}

// Upload một CV như trình duyệt: xin link rồi gửi file thẳng lên S3. Mọi hồ sơ dùng chung CV này.
function uploadCv() {
  const body = JSON.stringify({ purpose: "cv", content_type: "application/pdf" });
  const res = http.post(`${BASE_URL}/api/applications/uploads`, body, params("setup"));
  if (res.status !== 201) throw new Error(`Xin link upload trả ${res.status}: ${res.body}`);
  const { key, url, fields } = res.json();

  // Tự ghép multipart vì S3 bắt buộc phần "file" nằm cuối, còn k6 không giữ thứ tự khi truyền object.
  const boundary = "----k6loadtest";
  const parts = Object.entries(fields).map(
    ([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  );
  parts.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cv.pdf"\r\n` +
      `Content-Type: application/pdf\r\n\r\n${CV}\r\n--${boundary}--\r\n`,
  );
  const upload = http.post(url, parts.join(""), {
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
    tags: { name: "setup" },
  });
  if (upload.status !== 204) throw new Error(`Upload CV lên S3 trả ${upload.status}: ${upload.body}`);
  return key;
}

export function setup() {
  if (!BASE_URL || !TOKEN) throw new Error("Thiếu BASE_URL hoặc ID_TOKEN, xem docs/load-test.md.");

  // Mỗi ứng viên chỉ nộp một lần cho mỗi tin, nên bỏ các tin đã nộp ở lần chạy trước.
  const applied = new Set();
  for (let path = "/api/applications/mine?page_size=50"; path; ) {
    const page = getJson(path);
    page.results.forEach(({ job_id }) => applied.add(job_id));
    path = page.next;
  }
  const jobIds = DEMO_EMPLOYERS.flatMap((id) => getJson(`/api/jobs?employer_id=${id}&page_size=50`).results)
    .map(({ id }) => id)
    .filter((id) => !applied.has(id));
  if (jobIds.length < COUNT) {
    throw new Error(`Chỉ còn ${jobIds.length} tin mẫu chưa nộp, cần ${COUNT}. Giảm COUNT hoặc dùng ứng viên khác.`);
  }
  return { jobIds: jobIds.slice(0, COUNT), cvKey: uploadCv(), before: applied.size };
}

export default function ({ jobIds, cvKey }) {
  const jobId = jobIds[exec.scenario.iterationInTest];
  if (!jobId) return; // k6 có thể chạy dư một lượt ở cuối
  const body = JSON.stringify({ job_id: jobId, cv_key: cvKey, cover_letter: "Hồ sơ tạo bởi load test." });
  const res = http.post(`${BASE_URL}/api/applications`, body, params("submit"));
  throttled.add(res.status === 429);
  if (!check(res, { "trả 201": (r) => r.status === 201 })) console.error(`Nộp hồ sơ trả ${res.status}: ${res.body}`);
}

// Đếm lại trong database: số hồ sơ tăng thêm phải bằng số request trả 201.
export function teardown({ before }) {
  console.log(`Số hồ sơ đã lưu thêm: ${getJson("/api/applications/mine?page_size=1").count - before}`);
}
