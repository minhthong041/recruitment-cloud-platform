"""Test API /api/users/me/* (việc 18). Danh tính gửi qua header x-user-* như API Gateway ghi."""

import contextlib
import http.client
import json
import uuid
from unittest import mock
from urllib.error import URLError

from django.db import IntegrityError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from users import job_client
from users.models import (
    CandidateProfile,
    CandidateSkill,
    Role,
    User,
    UserAddress,
    Ward,
    WorkExperience,
)
from users.serializers import PHONE_TAKEN, CandidateProfileSerializer

CATALOG = {
    1: {"name": "Python", "slug": "python"},
    2: {"name": "Django", "slug": "django"},
    3: {"name": "AWS", "slug": "aws"},
}


def avatar_key(sub, ext="png"):
    return f"avatars/{sub}/{uuid.uuid4()}.{ext}"


def fake_fetch_skills(ids):
    return {i: CATALOG[i] for i in ids if i in CATALOG}


class ApiTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

    def as_user(self, groups="candidate", sub=None, email="an@example.com"):
        sub = sub or uuid.uuid4()
        headers = {"x-user-sub": str(sub)}
        if groups is not None:
            headers["x-user-groups"] = groups
        if email is not None:
            headers["x-user-email"] = email
        self.client.credentials(
            **{f"HTTP_{k.upper().replace('-', '_')}": v for k, v in headers.items()}
        )
        return sub

    def register(self, groups="candidate", **kwargs):
        sub = self.as_user(groups, **kwargs)
        response = self.client.get("/api/users/me")
        self.assertEqual(response.status_code, 200, response.content)
        return sub

    def make_candidate_profile(self, sub, **data):
        payload = {"full_name": "Nguyễn Văn An", **data}
        response = self.client.put("/api/users/me/candidate-profile", payload, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        return response


class IdentityTests(ApiTestCase):
    def test_missing_sub_returns_401(self):
        response = self.client.get("/api/users/me")
        self.assertEqual(response.status_code, 401)

    def test_invalid_sub_returns_401(self):
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid", HTTP_X_USER_GROUPS="candidate")
        self.assertEqual(self.client.get("/api/users/me").status_code, 401)

    def test_health_is_public(self):
        self.assertEqual(self.client.get("/api/users/health").status_code, 200)

    def test_groups_formats(self):
        for raw in ("candidate", "[candidate]", " Candidate "):
            with self.subTest(raw=raw):
                self.as_user(raw)
                response = self.client.get("/api/users/me")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["role"], "candidate")

    def test_none_or_ambiguous_groups_return_403(self):
        for raw in (
            None,
            "",
            "none",
            "candidate,employer",
            "[candidate employer]",
            "candidate,admin",
        ):
            with self.subTest(raw=raw):
                self.as_user(raw)
                self.assertEqual(self.client.get("/api/users/me").status_code, 403)


class MeTests(ApiTestCase):
    def test_first_call_creates_user_with_lowercase_email(self):
        sub = self.as_user("employer", email="An.Nguyen@Example.COM")
        response = self.client.get("/api/users/me")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["id"], str(sub))
        self.assertEqual(body["email"], "an.nguyen@example.com")
        self.assertEqual(body["role"], "employer")
        self.assertTrue(body["is_active"])
        self.assertFalse(body["has_profile"])
        self.assertIn("created_at", body)
        self.assertEqual(User.objects.count(), 1)

    def test_repeated_call_keeps_single_record(self):
        sub = self.register()
        self.client.get("/api/users/me")
        self.assertEqual(User.objects.filter(pk=sub).count(), 1)

    def test_email_and_role_follow_token(self):
        sub = self.register("candidate", email="old@example.com")
        self.as_user("employer", sub=sub, email="New@Example.com")
        body = self.client.get("/api/users/me").json()
        self.assertEqual(body["email"], "new@example.com")
        self.assertEqual(body["role"], "employer")
        user = User.objects.get(pk=sub)
        self.assertEqual((user.email, user.role.name), ("new@example.com", "employer"))

    def test_missing_email_returns_401(self):
        self.as_user("candidate", email=None)
        self.assertEqual(self.client.get("/api/users/me").status_code, 401)
        self.assertEqual(User.objects.count(), 0)

    def test_same_email_different_sub_creates_new_record(self):
        self.register(email="an@example.com")
        self.register(email="an@example.com")
        self.assertEqual(User.objects.filter(email="an@example.com").count(), 2)

    def test_has_profile_after_creating_candidate_profile(self):
        sub = self.register()
        self.make_candidate_profile(sub)
        self.assertTrue(self.client.get("/api/users/me").json()["has_profile"])

    @mock.patch("users.job_client.fetch_skills", side_effect=fake_fetch_skills)
    def test_other_endpoints_require_me_first(self, fetch):
        self.as_user("candidate")
        for method, url, data in (
            ("get", "/api/users/me/candidate-profile", None),
            ("put", "/api/users/me/candidate-profile", {"full_name": "A"}),
            ("get", "/api/users/me/skills", None),
            ("put", "/api/users/me/skills", [{"skill_id": 1}]),
            ("get", "/api/users/me/experiences", None),
            ("post", "/api/users/me/experiences", {}),
            ("patch", "/api/users/me/experiences/1", {}),
            ("delete", "/api/users/me/experiences/1", None),
            ("get", "/api/users/me/addresses", None),
            ("post", "/api/users/me/addresses", {}),
            ("patch", "/api/users/me/addresses/1", {}),
            ("delete", "/api/users/me/addresses/1", None),
        ):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, data, format="json")
                self.assertEqual(response.status_code, 404)
                self.assertIn("GET /api/users/me", response.json()["detail"])
        self.assertEqual(User.objects.count(), 0)

    def test_email_too_long_returns_400(self):
        self.as_user("candidate", email="a" * 90 + "@example.com")
        response = self.client.get("/api/users/me")
        self.assertEqual(response.status_code, 400)
        self.assertIn("detail", response.json())
        self.assertEqual(User.objects.count(), 0)

    def test_401_message_and_health_ignores_headers(self):
        response = self.client.get("/api/users/me")
        self.assertEqual(response.json(), {"detail": "Chưa đăng nhập."})
        self.client.credentials(HTTP_X_USER_SUB="bad")
        self.assertEqual(self.client.get("/api/users/health").status_code, 200)

    def test_none_group_forbidden_everywhere(self):
        sub = self.register("candidate")
        self.as_user("none", sub=sub)
        for url in (
            "/api/users/me",
            "/api/users/me/candidate-profile",
            "/api/users/me/experiences",
            "/api/users/me/addresses",
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 403)


class CandidateProfileTests(ApiTestCase):
    def test_get_without_profile_returns_404(self):
        self.register()
        self.assertEqual(self.client.get("/api/users/me/candidate-profile").status_code, 404)

    def test_put_creates_then_overwrites(self):
        sub = self.register()
        key = avatar_key(sub)
        response = self.make_candidate_profile(
            sub,
            phone_number="+84901234567",
            avatar_key=key,
            experience_years=3,
            bio="Xin chào",
        )
        body = response.json()
        self.assertEqual(body["user_id"], str(sub))
        self.assertEqual(body["phone_number"], "+84901234567")
        self.assertEqual(body["avatar_key"], key)

        # Ghi đè toàn bộ: trường không gửi thành null.
        body = self.make_candidate_profile(sub, full_name="Tên mới").json()
        self.assertEqual(body["full_name"], "Tên mới")
        self.assertIsNone(body["phone_number"])
        self.assertIsNone(body["avatar_key"])
        self.assertIsNone(body["experience_years"])
        self.assertIsNone(body["bio"])
        self.assertEqual(CandidateProfile.objects.count(), 1)
        self.assertEqual(self.client.get("/api/users/me/candidate-profile").json(), body)

    def test_validation_errors(self):
        sub = self.register()
        cases = {
            "full_name": {"full_name": ""},
            "phone_number": {"full_name": "A", "phone_number": "12ab"},
            "experience_years": {"full_name": "A", "experience_years": -1},
        }
        for field, payload in cases.items():
            with self.subTest(field=field):
                response = self.client.put(
                    "/api/users/me/candidate-profile", payload, format="json"
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        self.assertFalse(CandidateProfile.objects.filter(pk=sub).exists())

    def test_avatar_key_must_belong_to_caller(self):
        sub = self.register()
        good = avatar_key(sub)
        for key in (
            avatar_key(uuid.uuid4()),
            f"logos/{sub}/{uuid.uuid4()}.png",
            f"avatars/{sub}/",
            f"avatars/{sub}/a.png",
            f"avatars/{sub}/../{uuid.uuid4()}/{uuid.uuid4()}.png",
            f"avatars/{sub}/a/{uuid.uuid4()}.png",
            f"avatars/{sub}/ {uuid.uuid4()}.png",
            avatar_key(sub, "pdf"),
            good.upper(),
        ):
            with self.subTest(key=key):
                response = self.client.put(
                    "/api/users/me/candidate-profile",
                    {"full_name": "A", "avatar_key": key},
                    format="json",
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("avatar_key", response.json())

    def test_avatar_key_accepts_upload_formats(self):
        sub = self.register()
        for ext in ("jpg", "png", "webp"):
            with self.subTest(ext=ext):
                self.make_candidate_profile(sub, avatar_key=avatar_key(sub, ext))

    def test_concurrent_phone_conflict_returns_400(self):
        first = self.register()
        self.make_candidate_profile(first, phone_number="0901234567")
        self.register()
        # Giả lập request kia lưu cùng số ngay sau bước kiểm tra của serializer.
        with mock.patch(
            "users.serializers.CandidateProfileSerializer.validate_phone_number",
            side_effect=lambda value: value,
        ):
            response = self.client.put(
                "/api/users/me/candidate-profile",
                {"full_name": "B", "phone_number": "0901234567"},
                format="json",
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"phone_number": [PHONE_TAKEN]})

    def test_concurrent_first_put_retries_as_update(self):
        sub = self.register()
        original_save = CandidateProfileSerializer.save
        calls = []

        def save_once_conflicting(serializer, **kwargs):
            calls.append(serializer.instance)
            if len(calls) == 1:
                # Request kia vừa tạo hồ sơ trước: INSERT của request này trùng khóa chính.
                CandidateProfile.objects.create(user_id=sub, full_name="Request kia")
                raise IntegrityError("duplicate key")
            return original_save(serializer, **kwargs)

        # Bỏ transaction.atomic của view để dòng "request kia" tạo không bị rollback theo lỗi.
        with (
            mock.patch.object(CandidateProfileSerializer, "save", save_once_conflicting),
            mock.patch("users.views.transaction.atomic", contextlib.nullcontext),
        ):
            response = self.client.put(
                "/api/users/me/candidate-profile", {"full_name": "Của tôi"}, format="json"
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(CandidateProfile.objects.get(pk=sub).full_name, "Của tôi")
        self.assertIsNone(calls[0])
        self.assertIsNotNone(calls[1])

    def test_phone_taken_by_other_user(self):
        first = self.register()
        self.make_candidate_profile(first, phone_number="0901234567")
        self.register()
        response = self.client.put(
            "/api/users/me/candidate-profile",
            {"full_name": "B", "phone_number": "0901234567"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("phone_number", response.json())

    def test_keeping_own_phone_and_many_null_phones(self):
        first = self.register()
        self.make_candidate_profile(first, phone_number="0901234567")
        self.make_candidate_profile(first, phone_number="0901234567")
        second = self.register()
        self.make_candidate_profile(second)
        third = self.register()
        self.make_candidate_profile(third)
        self.assertEqual(CandidateProfile.objects.filter(phone_number__isnull=True).count(), 2)

    def test_employer_gets_403(self):
        self.register("employer")
        self.assertEqual(self.client.get("/api/users/me/candidate-profile").status_code, 403)
        response = self.client.put(
            "/api/users/me/candidate-profile", {"full_name": "A"}, format="json"
        )
        self.assertEqual(response.status_code, 403)


@mock.patch("users.job_client.fetch_skills", side_effect=fake_fetch_skills)
class SkillsTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.sub = self.register()

    def test_put_requires_profile(self, fetch):
        response = self.client.put("/api/users/me/skills", [{"skill_id": 1}], format="json")
        self.assertEqual(response.status_code, 400)

    def test_put_replaces_list_and_get_adds_names(self, fetch):
        self.make_candidate_profile(self.sub)
        response = self.client.put(
            "/api/users/me/skills",
            [{"skill_id": 2, "years_of_experience": 1}, {"skill_id": 1}],
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            response.json(),
            [
                {"skill_id": 1, "years_of_experience": None, "name": "Python", "slug": "python"},
                {"skill_id": 2, "years_of_experience": 1, "name": "Django", "slug": "django"},
            ],
        )
        response = self.client.put("/api/users/me/skills", [{"skill_id": 3}], format="json")
        self.assertEqual([s["skill_id"] for s in response.json()], [3])
        self.assertEqual(
            self.client.get("/api/users/me/skills").json(),
            [{"skill_id": 3, "years_of_experience": None, "name": "AWS", "slug": "aws"}],
        )

    def test_put_empty_list_clears(self, fetch):
        self.make_candidate_profile(self.sub)
        self.client.put("/api/users/me/skills", [{"skill_id": 1}], format="json")
        response = self.client.put("/api/users/me/skills", [], format="json")
        self.assertEqual(response.json(), [])
        self.assertEqual(CandidateSkill.objects.count(), 0)

    def test_duplicate_skill_returns_non_field_error(self, fetch):
        self.make_candidate_profile(self.sub)
        response = self.client.put(
            "/api/users/me/skills", [{"skill_id": 1}, {"skill_id": 1}], format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"non_field_errors": ["skill_id 1 bị lặp lại."]})

    def test_item_errors_are_positional(self, fetch):
        self.make_candidate_profile(self.sub)
        response = self.client.put(
            "/api/users/me/skills", [{"skill_id": 1}, {"skill_id": "x"}], format="json"
        )
        self.assertEqual(response.status_code, 400)
        body = response.json()
        self.assertEqual(body[0], {})
        self.assertIn("skill_id", body[1])

    def test_unknown_skill_returns_400_and_keeps_old_list(self, fetch):
        self.make_candidate_profile(self.sub)
        self.client.put("/api/users/me/skills", [{"skill_id": 1}], format="json")
        response = self.client.put(
            "/api/users/me/skills", [{"skill_id": 2}, {"skill_id": 99}], format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()[0], {})
        self.assertIn("skill_id", response.json()[1])
        self.assertEqual(list(CandidateSkill.objects.values_list("skill_id", flat=True)), [1])

    def test_too_many_and_not_a_list(self, fetch):
        self.make_candidate_profile(self.sub)
        too_many = [{"skill_id": i} for i in range(1, 32)]
        for payload in (too_many, {"skill_id": 1}):
            with self.subTest(payload=type(payload).__name__):
                response = self.client.put("/api/users/me/skills", payload, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("non_field_errors", response.json())

    def test_job_service_down_returns_503_and_keeps_old_list(self, fetch):
        self.make_candidate_profile(self.sub)
        self.client.put("/api/users/me/skills", [{"skill_id": 1}], format="json")
        fetch.side_effect = job_client.JobServiceUnavailable
        response = self.client.put("/api/users/me/skills", [{"skill_id": 2}], format="json")
        self.assertEqual(response.status_code, 503)
        self.assertIn("detail", response.json())
        self.assertEqual(list(CandidateSkill.objects.values_list("skill_id", flat=True)), [1])
        # GET vẫn trả danh sách, chỉ thiếu tên.
        self.assertEqual(
            self.client.get("/api/users/me/skills").json(),
            [{"skill_id": 1, "years_of_experience": None, "name": None, "slug": None}],
        )

    def test_get_without_profile_returns_empty(self, fetch):
        self.assertEqual(self.client.get("/api/users/me/skills").json(), [])

    def test_employer_gets_403(self, fetch):
        self.register("employer")
        self.assertEqual(self.client.get("/api/users/me/skills").status_code, 403)
        response = self.client.put("/api/users/me/skills", [], format="json")
        self.assertEqual(response.status_code, 403)


@override_settings(JOB_SERVICE_URL="http://job-service:8000", JOB_SERVICE_TIMEOUT=2)
class JobClientTests(TestCase):
    def fake_response(self, payload):
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps(payload).encode()
        return response

    @mock.patch("users.job_client.urlopen")
    def test_fetch_skills_calls_job_service(self, urlopen):
        urlopen.return_value = self.fake_response(
            [{"id": 1, "name": "Python", "slug": "python"}, {"id": 5, "name": "X", "slug": "x"}]
        )
        result = job_client.fetch_skills([2, 1, 1])
        self.assertEqual(result, {1: {"name": "Python", "slug": "python"}})
        url = urlopen.call_args.args[0]
        self.assertEqual(url, "http://job-service:8000/api/jobs/skills?ids=1%2C2")
        self.assertEqual(urlopen.call_args.kwargs["timeout"], 2)

    @mock.patch("users.job_client.urlopen")
    def test_empty_ids_skip_call(self, urlopen):
        self.assertEqual(job_client.fetch_skills([]), {})
        urlopen.assert_not_called()

    @mock.patch("users.job_client.urlopen")
    def test_errors_become_unavailable(self, urlopen):
        for effect in (
            URLError("down"),
            TimeoutError(),
            ConnectionResetError(),
            http.client.IncompleteRead(b""),
            http.client.BadStatusLine(""),
            http.client.InvalidURL("bad"),
            None,
        ):
            with self.subTest(effect=effect):
                if effect is None:
                    urlopen.side_effect = None
                    urlopen.return_value = self.fake_response({"detail": "lỗi"})
                else:
                    urlopen.side_effect = effect
                with self.assertRaises(job_client.JobServiceUnavailable):
                    job_client.fetch_skills([1])


class ExperienceTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.sub = self.register()

    def create(self, **data):
        payload = {"company_name": "ABC", "job_title": "Dev", "start_date": "2024-01-01", **data}
        return self.client.post("/api/users/me/experiences", payload, format="json")

    def test_post_requires_profile(self):
        self.assertEqual(self.create().status_code, 400)

    def test_crud_and_ordering(self):
        self.make_candidate_profile(self.sub)
        old = self.create(start_date="2020-01-01", end_date="2021-01-01").json()
        new = self.create(start_date="2023-05-01").json()
        self.assertIsNone(new["end_date"])
        listed = self.client.get("/api/users/me/experiences").json()
        self.assertEqual([e["id"] for e in listed], [new["id"], old["id"]])

        response = self.client.patch(
            f"/api/users/me/experiences/{old['id']}", {"job_title": "Lead"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["job_title"], "Lead")
        self.assertEqual(response.json()["end_date"], "2021-01-01")

        response = self.client.delete(f"/api/users/me/experiences/{old['id']}")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(WorkExperience.objects.filter(pk=old["id"]).exists())

    def test_end_date_before_start_date(self):
        self.make_candidate_profile(self.sub)
        response = self.create(start_date="2024-01-01", end_date="2023-01-01")
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_date", response.json())

        created = self.create(start_date="2024-01-01", end_date="2024-06-01").json()
        # PATCH chỉ một ngày vẫn so với ngày còn lại đang lưu.
        response = self.client.patch(
            f"/api/users/me/experiences/{created['id']}",
            {"start_date": "2025-01-01"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_date", response.json())

    def test_required_fields(self):
        self.make_candidate_profile(self.sub)
        response = self.client.post("/api/users/me/experiences", {}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {"company_name", "job_title", "start_date"})

    def test_other_users_experience_returns_404(self):
        self.make_candidate_profile(self.sub)
        exp_id = self.create().json()["id"]
        other = self.register()
        self.make_candidate_profile(other)
        url = f"/api/users/me/experiences/{exp_id}"
        self.assertEqual(self.client.patch(url, {"job_title": "X"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(WorkExperience.objects.get(pk=exp_id).job_title, "Dev")

    def test_employer_gets_403(self):
        self.make_candidate_profile(self.sub)
        exp_id = self.create().json()["id"]
        self.register("employer")
        self.assertEqual(self.client.get("/api/users/me/experiences").status_code, 403)
        self.assertEqual(self.create().status_code, 403)
        self.assertEqual(self.client.delete(f"/api/users/me/experiences/{exp_id}").status_code, 403)


class AddressTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.sub = self.register("employer")
        self.ward = Ward.objects.select_related("province").first()
        self.other_ward = Ward.objects.exclude(province=self.ward.province).first()

    def create(self, **data):
        payload = {"ward_code": self.ward.code, "address_line_text1": "Số 12 Nguyễn Trãi", **data}
        return self.client.post("/api/users/me/addresses", payload, format="json")

    def test_create_builds_full_address(self):
        response = self.create(address_line_text2="Tầng 3")
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            body["full_address_text"],
            f"Số 12 Nguyễn Trãi, Tầng 3, {self.ward.name}, {self.ward.province.name}",
        )
        self.assertEqual(
            body["ward"],
            {
                "code": self.ward.code,
                "name": self.ward.name,
                "province_code": self.ward.province_id,
            },
        )
        self.assertEqual(
            body["province"], {"code": self.ward.province_id, "name": self.ward.province.name}
        )
        self.assertNotIn("ward_code", body)

    def test_line2_optional_and_blank_becomes_null(self):
        body = self.create(address_line_text2="").json()
        self.assertIsNone(body["address_line_text2"])
        self.assertEqual(
            body["full_address_text"],
            f"Số 12 Nguyễn Trãi, {self.ward.name}, {self.ward.province.name}",
        )

    def test_patch_rebuilds_full_address(self):
        address_id = self.create().json()["id"]
        response = self.client.patch(
            f"/api/users/me/addresses/{address_id}",
            {"ward_code": self.other_ward.code},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["full_address_text"],
            f"Số 12 Nguyễn Trãi, {self.other_ward.name}, {self.other_ward.province.name}",
        )

    def test_patch_only_line2_keeps_line1_and_ward(self):
        address_id = self.create(address_line_text2="Tầng 3").json()["id"]
        url = f"/api/users/me/addresses/{address_id}"
        body = self.client.patch(url, {"address_line_text2": "Tầng 5"}, format="json").json()
        self.assertEqual(
            body["full_address_text"],
            f"Số 12 Nguyễn Trãi, Tầng 5, {self.ward.name}, {self.ward.province.name}",
        )
        body = self.client.patch(url, {"address_line_text2": None}, format="json").json()
        self.assertIsNone(body["address_line_text2"])
        self.assertEqual(
            body["full_address_text"],
            f"Số 12 Nguyễn Trãi, {self.ward.name}, {self.ward.province.name}",
        )

    def test_validation(self):
        for payload in (
            {"ward_code": "99999999"},
            {"address_line_text1": ""},
            {"address_line_text2": "x" * 46},
        ):
            with self.subTest(payload=payload):
                response = self.create(**payload)
                self.assertEqual(response.status_code, 400)
                self.assertIn(next(iter(payload)), response.json())

    def test_list_only_own_and_delete(self):
        mine = self.create().json()["id"]
        self.register("candidate")
        theirs = self.create().json()["id"]
        self.assertEqual(
            [a["id"] for a in self.client.get("/api/users/me/addresses").json()], [theirs]
        )
        url = f"/api/users/me/addresses/{mine}"
        self.assertEqual(self.client.patch(url, {}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/users/me/addresses/{theirs}").status_code, 204)
        self.assertEqual(UserAddress.objects.count(), 1)


class RoleRecordTests(TestCase):
    def test_roles_seeded(self):
        self.assertEqual(
            set(Role.objects.values_list("name", flat=True)), {"candidate", "employer", "admin"}
        )
