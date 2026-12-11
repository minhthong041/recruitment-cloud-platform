import { createBrowserRouter, Navigate } from "react-router";
import { RequireRole } from "./auth/RequireRole.jsx";
import { ROLES } from "./auth/mode.js";
import { AppLayout } from "./layouts/AppLayout.jsx";
import AboutPage from "./pages/AboutPage.jsx";
import CandidateApplicationsPage from "./pages/candidate/ApplicationsPage.jsx";
import CandidateProfilePage from "./pages/candidate/ProfilePage.jsx";
import CompanyPage from "./pages/CompanyPage.jsx";
import ApplicationDetailPage from "./pages/employer/ApplicationDetailPage.jsx";
import EmployerApplicationsPage from "./pages/employer/ApplicationsPage.jsx";
import CompanyProfilePage from "./pages/employer/CompanyProfilePage.jsx";
import JobFormPage from "./pages/employer/JobFormPage.jsx";
import EmployerJobsPage from "./pages/employer/JobsPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import JobDetailPage from "./pages/JobDetailPage.jsx";
import JobsPage from "./pages/JobsPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import NotificationsPage from "./pages/NotificationsPage.jsx";
import PolicyPage from "./pages/PolicyPage.jsx";
import PrivacyPage from "./pages/PrivacyPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import StatusPage from "./pages/StatusPage.jsx";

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
