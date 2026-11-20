import { useEffect, useState } from "react";
import { apiGet } from "./api/client.js";

// Trang tạm thời: kiểm tra kết nối tới các service (walking skeleton - Đợt 1).
const SERVICES = [
  { name: "User Service", path: "/api/users/health" },
  { name: "Job Service", path: "/api/jobs/health" },
  { name: "Application Service", path: "/api/applications/health" },
  { name: "Recommendation Service", path: "/api/recommendations/health" },
];

export default function App() {
  const [statuses, setStatuses] = useState({});

  useEffect(() => {
    SERVICES.forEach(({ name, path }) => {
      apiGet(path)
        .then((data) => setStatuses((s) => ({ ...s, [name]: data.status })))
        .catch((err) => setStatuses((s) => ({ ...s, [name]: `lỗi: ${err.message}` })));
    });
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "48px auto", padding: "0 16px" }}>
      <h1>Recruitment Cloud Platform</h1>
      <p>Trạng thái các service:</p>
      <ul>
        {SERVICES.map(({ name }) => (
          <li key={name}>
            {name}: <strong>{statuses[name] ?? "đang kiểm tra..."}</strong>
          </li>
        ))}
      </ul>
    </main>
  );
}
