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

export default defineConfig({
  plugins: [react()],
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
