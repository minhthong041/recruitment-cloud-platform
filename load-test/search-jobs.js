// Load test GET /api/jobs (API công khai, chỉ đọc). Cách chạy và lưu ý: docs/load-test.md.
import http from "k6/http";
import { check } from "k6";
import { Rate } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:8002").replace(/\/+$/, "");
const PEAK_RPS = Number(__ENV.PEAK_RPS || 30);
const RAMP = __ENV.RAMP || "2m";
const HOLD = __ENV.HOLD || "10m";

// Tỉ lệ bị API Gateway chặn (429). Khác 0 nghĩa là chưa nâng giới hạn, số liệu không phản ánh service.
const throttled = new Rate("throttled");

// Mỗi kiểu tìm kiếm là một nhóm số liệu riêng (tag name) để so p95. Từ khóa và slug khớp dữ liệu mẫu seed_demo_jobs.
const SEARCHES = [
  { name: "newest", queries: [""] },
  { name: "keyword", queries: ["q=kế toán", "q=marketing", "q=python", "q=nhân viên", "q=kho"] },
  { name: "filter", queries: ["province_code=01", "province_code=79", "skills=excel", "skills=python,react", "salary_min=15000000"] },
  { name: "keyword_filter", queries: ["q=nhân viên&province_code=79", "q=kế toán&ordering=salary_desc"] },
];

const jobsUrl = (query) => `${BASE_URL}/api/jobs${query && `?${encodeURI(query)}`}`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const options = {
  scenarios: {
    search: {
      // Giữ đúng số request mỗi giây dù service trả lời chậm, giống người dùng thật vẫn tiếp tục vào web.
      executor: "ramping-arrival-rate",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 50,
      maxVUs: 300,
      stages: [
        { target: PEAK_RPS, duration: RAMP },
        { target: PEAK_RPS, duration: HOLD },
        { target: 0, duration: "30s" },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<2000"], // cùng ngưỡng với alarm recruitment-api-latency-p95
    throttled: ["rate==0"],
    // Khai báo ngưỡng theo tag để k6 in riêng từng kiểu tìm kiếm ở phần kết quả.
    ...Object.fromEntries(SEARCHES.map(({ name }) => [`http_req_duration{name:${name}}`, ["p(95)<2000"]])),
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

// Gọi thử mỗi truy vấn một lần. Dừng ngay nếu service đang tắt, hoặc có truy vấn không ra tin nào: truy vấn rỗng chạy nhẹ
// hơn nên làm p95 đẹp hơn thực tế.
export function setup() {
  for (const query of SEARCHES.flatMap(({ queries }) => queries)) {
    const res = http.get(jobsUrl(query), { tags: { name: "setup" } });
    if (res.status !== 200) throw new Error(`GET ${res.url} trả ${res.status}: service đã bật chưa?`);
    if (!res.json("count")) throw new Error(`GET ${res.url} không ra tin nào: đã nạp seed_demo_jobs chưa?`);
  }
}

export default function () {
  const search = pick(SEARCHES);
  const res = http.get(jobsUrl(pick(search.queries)), { tags: { name: search.name }, timeout: "30s" });
  throttled.add(res.status === 429);
  check(res, { "trả 200": (r) => r.status === 200 });
}
