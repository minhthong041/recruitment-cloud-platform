import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { AuthProvider } from "./auth/AuthProvider.jsx";
import { createAppRouter, ROUTER_PROVIDER_PROPS } from "./router.jsx";
import { theme } from "./theme.js";
import { reloadOnChunkLoadError } from "./utils/chunkReload.js";
import { forgetScrollOnNewVisit } from "./utils/scroll.js";

// Phải chạy trước khi router đọc vị trí cuộn đã lưu.
forgetScrollOnNewVisit();
reloadOnChunkLoadError();
const router = createAppRouter();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <MantineProvider theme={theme}>
      <Notifications position="top-right" />
      <AuthProvider>
        <RouterProvider router={router} {...ROUTER_PROVIDER_PROPS} />
      </AuthProvider>
    </MantineProvider>
  </StrictMode>,
);
