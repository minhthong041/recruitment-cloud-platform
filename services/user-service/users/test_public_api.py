"""Test việc 19: hồ sơ công ty, xem hồ sơ người khác, API nội bộ, danh mục tỉnh/xã."""

import io
import uuid
from unittest import mock
from urllib.error import URLError

from django.test import override_settings

from users import application_client, job_client
from users.models import CandidateSkill, CompanyProfile, Province, Role, User, Ward
from users.serializers import WEBSITE_TAKEN, CompanyProfileSerializer
from users.test_api import ApiTestCase, fake_fetch_skills

TOKEN = "test-internal-token"


def logo_key(sub, ext="png"):
    return f"logos/{sub}/{uuid.uuid4()}.{ext}"


class CompanyProfileTests(ApiTestCase):
    url = "/api/users/me/company-profile"

    def put(self, **data):
        return self.client.put(self.url, {"company_name": "Công ty ABC", **data}, format="json")

    def test_create_then_get(self):
        sub = self.register("employer")
        key = logo_key(sub)
        response = self.put(description="Mô tả", website="https://abc.vn", logo_key=key)
        self.assertEqual(response.status_code, 200, response.content)
        body = self.client.get(self.url).json()
        self.assertEqual(body["user_id"], str(sub))
        self.assertEqual(body["company_name"], "Công ty ABC")
        self.assertEqual(body["website"], "https://abc.vn")
        self.assertEqual(body["logo_key"], key)

    def test_get_before_create_returns_404(self):
        self.register("employer")
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_requires_me_first(self):
        self.as_user("employer")
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.put().status_code, 404)

    def test_candidate_forbidden(self):
        self.register("candidate")
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.put().status_code, 403)

    def test_put_overwrites_omitted_fields(self):
        self.register("employer")
        self.put(description="Mô tả", website="https://abc.vn")
        body = self.put().json()
        self.assertIsNone(body["description"])
        self.assertIsNone(body["website"])

    def test_company_name_required(self):
        self.register("employer")
        response = self.client.put(self.url, {"company_name": "  "}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("company_name", response.json())

    def test_blank_website_saved_as_null(self):
        self.register("employer")
        self.assertIsNone(self.put(website="").json()["website"])

    def test_invalid_website(self):
        self.register("employer")
        response = self.put(website="khong-phai-url")
        self.assertEqual(response.status_code, 400)
        self.assertIn("website", response.json())

    def test_website_taken_by_other_company(self):
        self.register("employer")
        self.put(website="https://abc.vn")
        self.register("employer")
        response = self.put(website="https://abc.vn")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["website"], [WEBSITE_TAKEN])

    def test_website_normalized_before_unique_check(self):
        self.register("employer")
        self.assertEqual(self.put(website="HTTPS://ABC.vn/").json()["website"], "https://abc.vn")
        self.register("employer")
        for website in ["https://abc.vn", "https://Abc.VN/"]:
            response = self.put(website=website)
            self.assertEqual(response.status_code, 400, website)
            self.assertEqual(response.json()["website"], [WEBSITE_TAKEN])
        # Đường dẫn khác là website khác.
        self.assertEqual(self.put(website="https://abc.vn/tuyen-dung").status_code, 200)

    def test_website_only_http_https(self):
        self.register("employer")
        response = self.put(website="ftp://abc.vn")
        self.assertEqual(response.status_code, 400)
        self.assertIn("website", response.json())

    def test_keep_own_website(self):
        self.register("employer")
        self.put(website="https://abc.vn")
        self.assertEqual(self.put(website="https://abc.vn").status_code, 200)

    def test_website_race_returns_400(self):
        # Hai PUT đồng thời cùng website: serializer không thấy trùng, database chặn.
        self.register("employer")
        self.put(website="https://abc.vn")
        self.register("employer")
        with mock.patch.object(
            CompanyProfileSerializer, "validate_website", lambda self, value: value or None
        ):
            response = self.put(website="https://abc.vn")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["website"], [WEBSITE_TAKEN])

    def test_logo_key_must_belong_to_caller(self):
        self.register("employer")
        for key in [
            logo_key(uuid.uuid4()),
            f"avatars/{uuid.uuid4()}/{uuid.uuid4()}.png",
            "logos/../x.png",
        ]:
            response = self.put(logo_key=key)
            self.assertEqual(response.status_code, 400, key)
            self.assertIn("logo_key", response.json())

    def test_has_profile_in_me(self):
        self.register("employer")
        self.assertFalse(self.client.get("/api/users/me").json()["has_profile"])
        self.put()
        self.assertTrue(self.client.get("/api/users/me").json()["has_profile"])


class PublicCompanyProfileTests(ApiTestCase):
    def test_public_without_identity(self):
        sub = self.register("employer")
        self.client.put(
            "/api/users/me/company-profile", {"company_name": "Công ty ABC"}, format="json"
        )
        self.client.credentials()
        response = self.client.get(f"/api/users/{sub}/company-profile")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["company_name"], "Công ty ABC")

    def test_full_profile_readable_publicly(self):
        # Dữ liệu job-service sẽ chép khi tạo/sửa tin (company_name, logo_key).
        sub = self.register("employer")
        payload = {
            "company_name": "Công ty ABC",
            "description": "Mô tả",
            "website": "https://abc.vn",
            "logo_key": logo_key(sub, "webp"),
        }
        saved = self.client.put("/api/users/me/company-profile", payload, format="json").json()
        self.client.credentials()
        body = self.client.get(f"/api/users/{sub}/company-profile").json()
        self.assertEqual(body, saved)
        self.assertEqual({k: body[k] for k in payload}, payload)

    def test_identity_headers_ignored(self):
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid")
        response = self.client.get(f"/api/users/{uuid.uuid4()}/company-profile")
        self.assertEqual(response.status_code, 404)

    def test_unknown_returns_404(self):
        self.assertEqual(
            self.client.get(f"/api/users/{uuid.uuid4()}/company-profile").status_code, 404
        )


@mock.patch("users.job_client.fetch_skills", side_effect=fake_fetch_skills)
class CandidateProfileDetailTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        # Mặc định coi như ứng viên đã nộp vào tin của employer; test quyền tự đổi giá trị.
        patcher = mock.patch(
            "users.application_client.has_applied", autospec=True, return_value=True
        )
        self.has_applied = patcher.start()
        self.addCleanup(patcher.stop)

    def make_candidate(self):
        sub = self.register("candidate")
        self.make_candidate_profile(sub, phone_number="0901234567", bio="Giới thiệu")
        self.client.put(
            "/api/users/me/skills",
            [{"skill_id": 2}, {"skill_id": 1, "years_of_experience": 3}],
            format="json",
        )
        self.client.post(
            "/api/users/me/experiences",
            {"company_name": "Công ty X", "job_title": "Dev", "start_date": "2024-01-01"},
            format="json",
        )
        return sub

    def test_employer_sees_profile_without_contact(self, _fetch):
        sub = self.make_candidate()
        employer = self.as_user("employer")  # Không cần gọi /me trước.
        response = self.client.get(f"/api/users/{sub}/candidate-profile")
        self.assertEqual(response.status_code, 200, response.content)
        self.has_applied.assert_called_once_with(employer, sub)
        body = response.json()
        self.assertEqual(body["user_id"], str(sub))
        self.assertEqual(body["full_name"], "Nguyễn Văn An")
        self.assertEqual(body["bio"], "Giới thiệu")
        self.assertNotIn("phone_number", body)
        self.assertNotIn("email", body)
        self.assertEqual([s["skill_id"] for s in body["skills"]], [1, 2])
        self.assertEqual(body["skills"][0]["name"], "Python")
        self.assertEqual(body["skills"][0]["years_of_experience"], 3)
        self.assertEqual(body["experiences"][0]["company_name"], "Công ty X")

    def test_candidate_sees_self(self, _fetch):
        sub = self.make_candidate()
        self.assertEqual(self.client.get(f"/api/users/{sub}/candidate-profile").status_code, 200)

    def test_other_candidate_forbidden(self, _fetch):
        sub = self.make_candidate()
        self.as_user("candidate")
        self.assertEqual(self.client.get(f"/api/users/{sub}/candidate-profile").status_code, 403)
        # Id không tồn tại cũng 403, không lộ id nào có hồ sơ.
        response = self.client.get(f"/api/users/{uuid.uuid4()}/candidate-profile")
        self.assertEqual(response.status_code, 403)

    def test_no_role_forbidden(self, _fetch):
        sub = self.make_candidate()
        self.as_user("none")
        self.assertEqual(self.client.get(f"/api/users/{sub}/candidate-profile").status_code, 403)

    def test_requires_login(self, _fetch):
        sub = self.make_candidate()
        self.client.credentials()
        self.assertEqual(self.client.get(f"/api/users/{sub}/candidate-profile").status_code, 401)

    def test_employer_forbidden_when_candidate_not_applied(self, _fetch):
        sub = self.make_candidate()
        self.as_user("employer")
        self.has_applied.return_value = False
        response = self.client.get(f"/api/users/{sub}/candidate-profile")
        self.assertEqual(response.status_code, 403)
        self.assertIn("đã nộp vào tin của bạn", response.json()["detail"])
        # Id không tồn tại cũng 403, không lộ id nào có hồ sơ.
        response = self.client.get(f"/api/users/{uuid.uuid4()}/candidate-profile")
        self.assertEqual(response.status_code, 403)

    def test_application_service_down_returns_503(self, _fetch):
        sub = self.make_candidate()
        self.as_user("employer")
        self.has_applied.side_effect = application_client.ApplicationServiceUnavailable
        response = self.client.get(f"/api/users/{sub}/candidate-profile")
        self.assertEqual(response.status_code, 503)

    def test_candidate_self_does_not_call_application_service(self, _fetch):
        sub = self.make_candidate()
        self.assertEqual(self.client.get(f"/api/users/{sub}/candidate-profile").status_code, 200)
        self.has_applied.assert_not_called()

    def test_unknown_returns_404(self, _fetch):
        self.as_user("employer")
        response = self.client.get(f"/api/users/{uuid.uuid4()}/candidate-profile")
        self.assertEqual(response.status_code, 404)

    def test_job_service_down_names_null(self, fetch):
        sub = self.make_candidate()
        self.as_user("employer")
        fetch.side_effect = job_client.JobServiceUnavailable
        body = self.client.get(f"/api/users/{sub}/candidate-profile").json()
        self.assertEqual(len(body["skills"]), 2)
        self.assertIsNone(body["skills"][0]["name"])


@override_settings(INTERNAL_API_TOKEN=TOKEN)
@mock.patch("users.job_client.fetch_skills", side_effect=fake_fetch_skills)
class InternalApiTests(ApiTestCase):
    def internal_get(self, path, token=TOKEN):
        self.client.credentials()
        headers = {} if token is None else {"HTTP_X_INTERNAL_TOKEN": token}
        return self.client.get(path, **headers)

    def test_missing_or_wrong_token(self, _fetch):
        sub = self.register("candidate")
        for path in [f"/api/users/internal/{sub}", f"/api/users/internal/{sub}/skills"]:
            self.assertEqual(self.internal_get(path, token=None).status_code, 403, path)
            self.assertEqual(self.internal_get(path, token="sai").status_code, 403, path)

    def test_unconfigured_token_rejects_all(self, _fetch):
        sub = self.register("candidate")
        with override_settings(INTERNAL_API_TOKEN=""):
            self.assertEqual(
                self.internal_get(f"/api/users/internal/{sub}", token="").status_code, 403
            )

    def test_user_headers_not_needed(self, _fetch):
        sub = self.register("candidate")
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid", HTTP_X_INTERNAL_TOKEN=TOKEN)
        self.assertEqual(self.client.get(f"/api/users/internal/{sub}").status_code, 200)

    def test_candidate_display_name(self, _fetch):
        sub = self.register("candidate", email="An@Example.com")
        self.assertIsNone(self.internal_get(f"/api/users/internal/{sub}").json()["display_name"])
        self.as_user("candidate", sub=sub)
        self.make_candidate_profile(sub)
        body = self.internal_get(f"/api/users/internal/{sub}").json()
        self.assertEqual(
            body,
            {
                "id": str(sub),
                "email": "an@example.com",
                "role": "candidate",
                "is_active": True,
                "display_name": "Nguyễn Văn An",
            },
        )

    def test_employer_display_name(self, _fetch):
        sub = self.register("employer")
        self.client.put(
            "/api/users/me/company-profile", {"company_name": "Công ty ABC"}, format="json"
        )
        body = self.internal_get(f"/api/users/internal/{sub}").json()
        self.assertEqual(body["role"], "employer")
        self.assertEqual(body["display_name"], "Công ty ABC")

    def test_unknown_user_404(self, _fetch):
        self.assertEqual(self.internal_get(f"/api/users/internal/{uuid.uuid4()}").status_code, 404)

    def test_skills(self, _fetch):
        sub = self.register("candidate")
        self.make_candidate_profile(sub)
        CandidateSkill.objects.create(candidate_id=sub, skill_id=3, years_of_experience=1)
        body = self.internal_get(f"/api/users/internal/{sub}/skills").json()
        self.assertEqual(
            body, [{"skill_id": 3, "years_of_experience": 1, "name": "AWS", "slug": "aws"}]
        )

    def test_skills_without_profile_empty(self, _fetch):
        sub = self.register("candidate")
        self.assertEqual(self.internal_get(f"/api/users/internal/{sub}/skills").json(), [])

    def test_skills_job_service_down(self, fetch):
        sub = self.register("candidate")
        self.make_candidate_profile(sub)
        CandidateSkill.objects.create(candidate_id=sub, skill_id=1)
        fetch.side_effect = job_client.JobServiceUnavailable
        body = self.internal_get(f"/api/users/internal/{sub}/skills").json()
        self.assertIsNone(body[0]["name"])

    def test_skills_not_candidate_404(self, _fetch):
        sub = self.register("employer")
        self.assertEqual(self.internal_get(f"/api/users/internal/{sub}/skills").status_code, 404)
        unknown = f"/api/users/internal/{uuid.uuid4()}/skills"
        self.assertEqual(self.internal_get(unknown).status_code, 404)

    def test_stored_role_used(self, _fetch):
        # Không có token người dùng: vai trò theo users.role_id.
        sub = self.register("candidate")
        User.objects.filter(pk=sub).update(role=Role.objects.get(name=Role.EMPLOYER))
        self.assertEqual(self.internal_get(f"/api/users/internal/{sub}/skills").status_code, 404)


class CatalogTests(ApiTestCase):
    def test_provinces_public(self):
        response = self.client.get("/api/users/provinces")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body), Province.objects.count())
        self.assertEqual(set(body[0]), {"code", "name"})
        self.assertEqual([p["code"] for p in body], sorted(p["code"] for p in body))

    def test_wards_of_province(self):
        province = Province.objects.first()
        response = self.client.get(f"/api/users/provinces/{province.code}/wards")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body), Ward.objects.filter(province=province).count())
        self.assertTrue(all(w["province_code"] == province.code for w in body))

    def test_unknown_province_404(self):
        self.assertEqual(self.client.get("/api/users/provinces/999/wards").status_code, 404)

    def test_identity_headers_ignored(self):
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid")
        self.assertEqual(self.client.get("/api/users/provinces").status_code, 200)


class CompanyProfileModelTests(ApiTestCase):
    def test_company_profile_cascade_with_user(self):
        sub = self.register("employer")
        self.client.put(
            "/api/users/me/company-profile", {"company_name": "Công ty ABC"}, format="json"
        )
        User.objects.filter(pk=sub).delete()
        self.assertFalse(CompanyProfile.objects.filter(pk=sub).exists())


@override_settings(
    APPLICATION_SERVICE_URL="http://application-service:8000/",
    INTERNAL_API_TOKEN=TOKEN,
)
class ApplicationClientTests(ApiTestCase):
    employer = uuid.UUID("33333333-3333-4333-8333-333333333333")
    candidate = uuid.UUID("11111111-1111-4111-8111-111111111111")

    def fake_response(self, body):
        response = mock.MagicMock()
        response.__enter__.return_value = io.BytesIO(body)
        return response

    @mock.patch("users.application_client.urlopen")
    def test_sends_token_and_reads_result(self, urlopen):
        urlopen.return_value = self.fake_response(b'{"has_applied": true}')
        self.assertTrue(application_client.has_applied(self.employer, self.candidate))
        request = urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "http://application-service:8000/api/applications/internal/employers/"
            f"{self.employer}/candidates/{self.candidate}",
        )
        self.assertEqual(request.get_header("X-internal-token"), TOKEN)

    @mock.patch("users.application_client.urlopen")
    def test_false_result(self, urlopen):
        urlopen.return_value = self.fake_response(b'{"has_applied": false}')
        self.assertFalse(application_client.has_applied(self.employer, self.candidate))

    @mock.patch("users.application_client.urlopen")
    def test_errors_raise_unavailable(self, urlopen):
        cases = [
            URLError("down"),
            TimeoutError(),
            self.fake_response(b"not json"),
            self.fake_response(b"{}"),
            self.fake_response(b'{"has_applied": "yes"}'),
        ]
        for case in cases:
            with self.subTest(case=case):
                if isinstance(case, Exception):
                    urlopen.side_effect, urlopen.return_value = case, None
                else:
                    urlopen.side_effect, urlopen.return_value = None, case
                with self.assertRaises(application_client.ApplicationServiceUnavailable):
                    application_client.has_applied(self.employer, self.candidate)
