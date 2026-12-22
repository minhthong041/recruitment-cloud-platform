"""Ma trận test theo hợp đồng docs/openapi/job-service.yaml (việc 43).

Endpoint của nhà tuyển dụng: 401 khi không có danh tính, 403 khi sai vai trò, 400 khi dữ liệu sai.
Endpoint công khai: bỏ qua header danh tính, id sai định dạng/không tồn tại trả 404, không ghi được.
"""

import uuid

from django.test import SimpleTestCase
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from jobs.auth import IsAdmin
from jobs.models import JobStatus

from .test_api import ApiTestCase, make_job, payload

EMPLOYER_ENDPOINTS = (
    ("post", "/api/jobs"),
    ("get", "/api/jobs/mine"),
    ("get", f"/api/jobs/mine/{uuid.uuid4()}"),
    ("patch", f"/api/jobs/{uuid.uuid4()}"),
)
PUBLIC_CATALOGS = (
    "/api/jobs/skills",
    "/api/jobs/provinces",
    "/api/jobs/currencies",
    "/api/jobs/work-models",
)


def send(client, method, path, body=None):
    return getattr(client, method)(path, body or {}, format="json")


class RoleMatrixTests(ApiTestCase):
    def test_employer_endpoints_require_identity(self):
        self.anonymous()
        for method, path in EMPLOYER_ENDPOINTS:
            with self.subTest(method=method, path=path):
                self.assertEqual(send(self.client, method, path).status_code, 401)

    def test_candidate_and_users_without_group_get_403(self):
        for groups in ("candidate", "admin", "none", "candidate,employer", "employer,admin", ""):
            self.as_user(groups)
            for method, path in EMPLOYER_ENDPOINTS:
                with self.subTest(groups=groups, method=method, path=path):
                    self.assertEqual(send(self.client, method, path).status_code, 403)

    def test_candidate_cannot_touch_existing_job(self):
        job = make_job()
        self.as_user("candidate")
        self.assertEqual(
            send(self.client, "patch", f"/api/jobs/{job.id}", {"status": "Closed"}).status_code,
            403,
        )
        self.assertEqual(send(self.client, "get", f"/api/jobs/mine/{job.id}").status_code, 403)
        job.refresh_from_db()
        self.assertEqual(job.status, JobStatus.OPEN)


class AdminRoleTests(ApiTestCase):
    def test_django_admin_site_is_not_exposed(self):
        # /api/jobs/admin/* dành cho API quản trị (việc 71), không phải trang Django admin.
        self.as_user("admin")
        for path in ("/api/jobs/admin/", "/api/jobs/admin/login/"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)


class IsAdminTests(SimpleTestCase):
    def test_only_single_admin_group_allowed(self):
        class AdminView(APIView):
            permission_classes = [IsAdmin]

            def get(self, request):
                return Response({"ok": True})

        cases = {
            "admin": 200,
            "candidate": 403,
            "employer": 403,
            "none": 403,
            "": 403,
            "employer,admin": 403,
        }
        for groups, expected in cases.items():
            with self.subTest(groups=groups):
                request = APIRequestFactory().get(
                    "/", HTTP_X_USER_SUB=str(uuid.uuid4()), HTTP_X_USER_GROUPS=groups
                )
                self.assertEqual(AdminView.as_view()(request).status_code, expected)


class InvalidBodyTests(ApiTestCase):
    def test_create_rejects_wrong_types(self):
        # Validate chạy trước khi gọi user-service (fetch_company đã được mock ở ApiTestCase).
        self.as_user()
        for body in (
            payload(skill_ids="1,2"),
            payload(salary_min="abc"),
            payload(deadline="31/12/2030"),
        ):
            with self.subTest(body=body):
                response = self.client.post("/api/jobs", body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(self.client.get("/api/jobs/mine").json()["count"], 0)

    def test_patch_rejects_invalid_values_and_keeps_job(self):
        owner = self.as_user()
        job = make_job(owner=owner)
        for body in (
            {"title": ""},
            {"work_model": "không-có"},
            {"province_code": "99999"},
            {"status": "bay-hơi"},
            {"salary_min": -1},
        ):
            with self.subTest(body=body):
                response = self.client.patch(f"/api/jobs/{job.id}", body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
        job.refresh_from_db()
        self.assertEqual(job.title, "Backend Developer")
        self.assertEqual(job.status, JobStatus.OPEN)


class PublicContractTests(ApiTestCase):
    def test_malformed_and_unknown_ids_are_404(self):
        self.anonymous()
        for path in (
            "/api/jobs/abc",
            f"/api/jobs/{uuid.uuid4()}",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)
        self.as_user()
        for path in ("/api/jobs/mine/abc", f"/api/jobs/mine/{uuid.uuid4()}"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)

    def test_public_endpoints_work_without_identity(self):
        job = make_job()
        self.anonymous()
        for path in ("/api/jobs/health", "/api/jobs", f"/api/jobs/{job.id}", *PUBLIC_CATALOGS):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 200)
