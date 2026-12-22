"""Ma trận test theo hợp đồng docs/openapi/user-service.yaml (việc 43).

Mỗi endpoint cần đăng nhập phải trả đúng: 401 khi không có danh tính, 403 khi sai vai trò,
400 khi dữ liệu sai. Các test chi tiết từng nghiệp vụ nằm ở test_api.py và test_public_api.py.
"""

import uuid
from unittest import mock

from django.test import SimpleTestCase
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from users.auth import IsAdmin
from users.models import CandidateProfile, Ward

from .test_api import ApiTestCase, fake_fetch_skills

SOME_ID = 1

CANDIDATE_ONLY = (
    ("get", "/api/users/me/candidate-profile"),
    ("put", "/api/users/me/candidate-profile"),
    ("get", "/api/users/me/skills"),
    ("put", "/api/users/me/skills"),
    ("get", "/api/users/me/experiences"),
    ("post", "/api/users/me/experiences"),
    ("patch", f"/api/users/me/experiences/{SOME_ID}"),
    ("delete", f"/api/users/me/experiences/{SOME_ID}"),
)
EMPLOYER_ONLY = (
    ("get", "/api/users/me/company-profile"),
    ("put", "/api/users/me/company-profile"),
)
BOTH_ROLES = (
    ("get", "/api/users/me"),
    ("get", "/api/users/me/addresses"),
    ("post", "/api/users/me/addresses"),
    ("patch", f"/api/users/me/addresses/{SOME_ID}"),
    ("delete", f"/api/users/me/addresses/{SOME_ID}"),
)


def send(client, method, path):
    return getattr(client, method)(path, {}, format="json")


class RoleMatrixTests(ApiTestCase):
    def test_every_me_endpoint_requires_identity(self):
        for method, path in (*CANDIDATE_ONLY, *EMPLOYER_ONLY, *BOTH_ROLES):
            with self.subTest(method=method, path=path):
                self.client.credentials()
                self.assertEqual(send(self.client, method, path).status_code, 401)

    @mock.patch("users.job_client.fetch_skills", side_effect=fake_fetch_skills)
    def test_employer_cannot_use_candidate_endpoints(self, _fetch):
        self.register("employer")
        for method, path in CANDIDATE_ONLY:
            with self.subTest(method=method, path=path):
                self.assertEqual(send(self.client, method, path).status_code, 403)

    def test_candidate_cannot_use_employer_endpoints(self):
        self.register("candidate")
        for method, path in EMPLOYER_ONLY:
            with self.subTest(method=method, path=path):
                self.assertEqual(send(self.client, method, path).status_code, 403)

    def test_both_roles_can_use_addresses_but_user_without_group_cannot(self):
        for groups in ("candidate", "employer"):
            with self.subTest(groups=groups):
                self.register(groups)
                self.assertEqual(self.client.get("/api/users/me/addresses").status_code, 200)
        for groups in ("none", "candidate,employer", ""):
            with self.subTest(groups=groups):
                self.as_user(groups)
                for method, path in BOTH_ROLES:
                    self.assertEqual(
                        send(self.client, method, path).status_code, 403, (method, path)
                    )


class AdminRoleTests(ApiTestCase):
    def test_me_returns_admin_role(self):
        self.as_user("admin")
        response = self.client.get("/api/users/me")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "admin")
        self.assertFalse(response.json()["has_profile"])

    def test_admin_cannot_use_candidate_or_employer_endpoints(self):
        self.register("admin")
        addresses = [item for item in BOTH_ROLES if item[1] != "/api/users/me"]
        for method, path in (*CANDIDATE_ONLY, *EMPLOYER_ONLY, *addresses):
            with self.subTest(method=method, path=path):
                self.assertEqual(send(self.client, method, path).status_code, 403)

    def test_admin_cannot_view_candidate_profile(self):
        sub = self.register("candidate")
        self.make_candidate_profile(sub)
        self.assertTrue(CandidateProfile.objects.filter(pk=sub).exists())
        self.register("admin")
        response = self.client.get(f"/api/users/{sub}/candidate-profile")
        self.assertEqual(response.status_code, 403)

    def test_django_admin_site_is_not_exposed(self):
        # /api/users/admin/* dành cho API quản trị (việc 69), không phải trang Django admin.
        self.as_user("admin")
        for path in ("/api/users/admin/", "/api/users/admin/login/"):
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
            "candidate,admin": 403,
        }
        for groups, expected in cases.items():
            with self.subTest(groups=groups):
                request = APIRequestFactory().get(
                    "/", HTTP_X_USER_SUB=str(uuid.uuid4()), HTTP_X_USER_GROUPS=groups
                )
                self.assertEqual(AdminView.as_view()(request).status_code, expected)


class InvalidBodyTests(ApiTestCase):
    def test_experience_patch_validation(self):
        self.register()
        self.make_candidate_profile(None)
        created = self.client.post(
            "/api/users/me/experiences",
            {"company_name": "ABC", "job_title": "Dev", "start_date": "2024-01-01"},
            format="json",
        ).json()
        url = f"/api/users/me/experiences/{created['id']}"
        for body in (
            {"end_date": "2023-01-01"},
            {"job_title": ""},
            {"start_date": "không-phải-ngày"},
            {"company_name": "x" * 300},
        ):
            with self.subTest(body=body):
                response = self.client.patch(url, body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(next(iter(body)), response.json())

    def test_address_patch_validation(self):
        self.register("employer")
        ward = Ward.objects.order_by("code").first()
        created = self.client.post(
            "/api/users/me/addresses",
            {"ward_code": ward.code, "address_line_text1": "Số 1"},
            format="json",
        ).json()
        url = f"/api/users/me/addresses/{created['id']}"
        for body in ({"ward_code": "99999999"}, {"address_line_text1": ""}):
            with self.subTest(body=body):
                response = self.client.patch(url, body, format="json")
                self.assertEqual(response.status_code, 400, response.content)


class PublicAndInternalContractTests(ApiTestCase):
    def test_malformed_ids_in_path_are_404_not_500(self):
        for path in (
            "/api/users/abc/company-profile",
            "/api/users/abc/candidate-profile",
            "/api/users/internal/abc",
            "/api/users/internal/abc/skills",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)
