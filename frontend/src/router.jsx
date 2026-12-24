import { lazy, useState } from "react";
import { createBrowserRouter, Navigate, useLocation } from "react-router";
import { RequireRole } from "./auth/RequireRole.jsx";
import { ROLES } from "./auth/mode.js";
import { AppLayout } from "./layouts/AppLayout.jsx";
import { RouteErrorPage } from "./pages/RouteErrorPage.jsx";

const pageLoaders = [];

/**
 * Trang lazy-load: mỗi trang là một chunk riêng, chỉ tải khi mở trang đó; AppLayout hiện vòng chờ trong lúc tải.
 * Trang đã tải xong (kể cả qua preloadPages) thì lần mở sau render ngay, không treo qua Suspense.
 */
export function lazyPage(load) {
  let Loaded = null;
  let failed = false;
  // Lần chuyển trang (location.key) đang dùng Lazy hiện tại.
  let lazyKey = null;
  const loadAndKeep = () =>
    load().then(
      (module) => {
        // Không tải được chunk và chunkReload.js đã chặn lỗi để tải lại trang: Vite trả về undefined thay vì ném lỗi.
        // Giữ vòng chờ tới khi trang tải lại, không để trang lỗi chớp lên.
        if (!module) return new Promise(() => {});
        Loaded = module.default;
        return module;
      },
      (error) => {
        failed = true;
        throw error;
      },
    );
  let Lazy = lazy(loadAndKeep);
  pageLoaders.push(loadAndKeep);
  return function Page(props) {
    const { key } = useLocation();
    // Chọn một lần khi gắn trang: đổi kiểu component giữa chừng sẽ gắn lại trang và mất state.
    const [Component] = useState(() => {
      if (Loaded) return Loaded;
      // React.lazy giữ mãi promise đã lỗi. Lần chuyển trang sau (vd. khi có mạng lại) thì tạo Lazy mới để tải lại
      // chunk. Trong cùng lần chuyển trang thì giữ Lazy cũ: React render lại trang chưa gắn xong sau khi lỗi,
      // tạo mới lúc đó sẽ tải lại mãi và không bao giờ tới trang lỗi.
      if (failed && key !== lazyKey) {
        failed = false;
        Lazy = lazy(loadAndKeep);
      }
      lazyKey = key;
      return Lazy;
    });
    return <Component {...props} />;
  };
}

/** Tải trước code của mọi trang (test dùng để render trang đồng bộ như trước khi lazy-load). */
export function preloadPages() {
  return Promise.all(pageLoaders.map((load) => load()));
}

const AboutPage = lazyPage(() => import("./pages/AboutPage.jsx"));
const ChangePasswordPage = lazyPage(() => import("./pages/ChangePasswordPage.jsx"));
const CandidateApplicationsPage = lazyPage(() => import("./pages/candidate/ApplicationsPage.jsx"));
const CandidateProfilePage = lazyPage(() => import("./pages/candidate/ProfilePage.jsx"));
const CompanyPage = lazyPage(() => import("./pages/CompanyPage.jsx"));
const ApplicationDetailPage = lazyPage(() => import("./pages/employer/ApplicationDetailPage.jsx"));
const EmployerApplicationsPage = lazyPage(() => import("./pages/employer/ApplicationsPage.jsx"));
const CompanyProfilePage = lazyPage(() => import("./pages/employer/CompanyProfilePage.jsx"));
const JobFormPage = lazyPage(() => import("./pages/employer/JobFormPage.jsx"));
const EmployerJobsPage = lazyPage(() => import("./pages/employer/JobsPage.jsx"));
const ForgotPasswordPage = lazyPage(() => import("./pages/ForgotPasswordPage.jsx"));
const HomePage = lazyPage(() => import("./pages/HomePage.jsx"));
const JobDetailPage = lazyPage(() => import("./pages/JobDetailPage.jsx"));
const JobsPage = lazyPage(() => import("./pages/JobsPage.jsx"));
const LoginPage = lazyPage(() => import("./pages/LoginPage.jsx"));
const NotFoundPage = lazyPage(() => import("./pages/NotFoundPage.jsx"));
const NotificationsPage = lazyPage(() => import("./pages/NotificationsPage.jsx"));
const PolicyPage = lazyPage(() => import("./pages/PolicyPage.jsx"));
const PrivacyPage = lazyPage(() => import("./pages/PrivacyPage.jsx"));
const RegisterPage = lazyPage(() => import("./pages/RegisterPage.jsx"));
const StatusPage = lazyPage(() => import("./pages/StatusPage.jsx"));
const AccountsPage = lazyPage(() => import("./pages/admin/AccountsPage.jsx"));
const JobModerationPage = lazyPage(() => import("./pages/admin/JobModerationPage.jsx"));
const OverviewPage = lazyPage(() => import("./pages/admin/OverviewPage.jsx"));

// Bảng route và người phụ trách nội dung: docs/frontend/wireframes.md
export const routes = [
  {
    element: <AppLayout />,
    // Lỗi của chính khung trang (AppLayout): trang lỗi thay cả màn hình.
    errorElement: <RouteErrorPage />,
    children: [
      {
        // Lỗi của một trang (render lỗi, không tải được chunk): trang lỗi hiện trong khung, header và footer vẫn dùng được.
        errorElement: <RouteErrorPage />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/jobs", element: <JobsPage /> },
          { path: "/about", element: <AboutPage /> },
          { path: "/policy", element: <PolicyPage /> },
          { path: "/privacy", element: <PrivacyPage /> },
          { path: "/jobs/:id", element: <JobDetailPage /> },
          { path: "/companies/:id", element: <CompanyPage /> },
          { path: "/login", element: <LoginPage /> },
          { path: "/register", element: <RegisterPage /> },
          { path: "/forgot-password", element: <ForgotPasswordPage /> },
          { path: "/status", element: <StatusPage /> },
          {
            path: "/admin",
            element: <RequireRole role={ROLES.ADMIN} />,
            children: [
              { index: true, element: <OverviewPage /> },
              { path: "jobs", element: <JobModerationPage /> },
              { path: "accounts", element: <AccountsPage /> },
              // Trang thống kê cũ: nay nằm trong Tổng quan.
              { path: "stats", element: <Navigate to="/admin" replace /> },
            ],
          },
          {
            element: <RequireRole />,
            children: [
              { path: "/notifications", element: <NotificationsPage /> },
              { path: "/account/password", element: <ChangePasswordPage /> },
            ],
          },
          {
            path: "/candidate",
            element: <RequireRole role={ROLES.CANDIDATE} />,
            children: [
              { path: "profile", element: <CandidateProfilePage /> },
              { path: "applications", element: <CandidateApplicationsPage /> },
              // Trang gợi ý cũ: nay là chế độ "Gợi ý cho bạn" của trang Việc làm.
              { path: "recommendations", element: <Navigate to="/jobs?view=recommended" replace /> },
            ],
          },
          {
            path: "/employer",
            element: <RequireRole role={ROLES.EMPLOYER} />,
            children: [
              { path: "company", element: <CompanyProfilePage /> },
              { path: "jobs", element: <EmployerJobsPage /> },
              { path: "jobs/new", element: <JobFormPage /> },
              { path: "jobs/:id/edit", element: <JobFormPage /> },
              { path: "applications", element: <EmployerApplicationsPage /> },
              { path: "applications/:id", element: <ApplicationDetailPage /> },
            ],
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

/**
 * Props cho RouterProvider của app. Mặc định React Router chuyển trang trong React.startTransition: khi trang mới
 * chưa tải chunk, React giữ nguyên trang cũ tới khi tải xong, người dùng bấm link mà không thấy gì (nhất là mạng
 * chậm). Tắt transition để Suspense trong AppLayout hiện vòng chờ ngay; trang đã tải vẫn render ngay như cũ.
 */
export const ROUTER_PROVIDER_PROPS = { useTransitions: false };

export function createAppRouter() {
  return createBrowserRouter(routes);
}
