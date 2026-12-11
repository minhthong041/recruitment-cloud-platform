import { lazy, useState } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { RequireRole } from "./auth/RequireRole.jsx";
import { ROLES } from "./auth/mode.js";
import { AppLayout } from "./layouts/AppLayout.jsx";

const pageLoaders = [];

/**
 * Trang lazy-load: mỗi trang là một chunk riêng, chỉ tải khi mở trang đó; AppLayout hiện vòng chờ trong lúc tải.
 * Trang đã tải xong (kể cả qua preloadPages) thì lần mở sau render ngay, không treo qua Suspense.
 */
function lazyPage(load) {
  let Loaded = null;
  const loadAndKeep = () =>
    load().then((module) => {
      Loaded = module.default;
      return module;
    });
  const Lazy = lazy(loadAndKeep);
  pageLoaders.push(loadAndKeep);
  return function Page(props) {
    // Chọn một lần khi gắn trang: đổi kiểu component giữa chừng sẽ gắn lại trang và mất state.
    const [Component] = useState(() => Loaded ?? Lazy);
    return <Component {...props} />;
  };
}

/** Tải trước code của mọi trang (test dùng để render trang đồng bộ như trước khi lazy-load). */
export function preloadPages() {
  return Promise.all(pageLoaders.map((load) => load()));
}

const AboutPage = lazyPage(() => import("./pages/AboutPage.jsx"));
const CandidateApplicationsPage = lazyPage(() => import("./pages/candidate/ApplicationsPage.jsx"));
const CandidateProfilePage = lazyPage(() => import("./pages/candidate/ProfilePage.jsx"));
const CompanyPage = lazyPage(() => import("./pages/CompanyPage.jsx"));
const ApplicationDetailPage = lazyPage(() => import("./pages/employer/ApplicationDetailPage.jsx"));
const EmployerApplicationsPage = lazyPage(() => import("./pages/employer/ApplicationsPage.jsx"));
const CompanyProfilePage = lazyPage(() => import("./pages/employer/CompanyProfilePage.jsx"));
const JobFormPage = lazyPage(() => import("./pages/employer/JobFormPage.jsx"));
const EmployerJobsPage = lazyPage(() => import("./pages/employer/JobsPage.jsx"));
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

// Bảng route và người phụ trách nội dung: docs/frontend/wireframes.md
export const routes = [
  {
    element: <AppLayout />,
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
      { path: "/status", element: <StatusPage /> },
      {
        element: <RequireRole />,
        children: [{ path: "/notifications", element: <NotificationsPage /> }],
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
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
