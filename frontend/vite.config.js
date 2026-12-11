import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Khi chạy local, Vite proxy đóng vai trò như API Gateway:
// định tuyến theo tiền tố URL tới từng service trong docker-compose.
const services = {
  "/api/users": 8001,
  "/api/jobs": 8002,
  "/api/applications": 8003,
  "/api/recommendations": 8004,
};

// Thư viện lớn dùng ở mọi trang tách thành chunk riêng: entry nhỏ lại (dưới ngưỡng 500 kB) và trình duyệt
// giữ cache các chunk này qua những lần deploy chỉ đổi code của app. Code từng trang được lazy-load ở router.jsx.
const VENDOR_CHUNKS = [
  ["vendor-react", /node_modules\/(react|react-dom|react-router|scheduler)\//],
  ["vendor-mantine", /node_modules\/@mantine\//],
  ["vendor-amplify", /node_modules\/(aws-amplify|@aws-amplify|@aws-crypto|@aws-sdk|@smithy)\//],
];

function manualChunks(id) {
  const path = id.replaceAll("\\", "/");
  return VENDOR_CHUNKS.find(([, pattern]) => pattern.test(path))?.[0];
}

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: { output: { manualChunks } },
  },
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      Object.entries(services).map(([prefix, port]) => [prefix, `http://localhost:${port}`]),
    ),
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.js",
    globals: true,
  },
});
