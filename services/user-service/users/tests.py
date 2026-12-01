import importlib
import unicodedata
import uuid
from datetime import date

from django.apps import apps as django_apps
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import SimpleTestCase, TestCase
from rest_framework import serializers

from users.models import (
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Province,
    Role,
    User,
    UserAddress,
    Ward,
    WorkExperience,
)

seed_migration = importlib.import_module("users.migrations.0002_seed_roles_locations")


class HealthCheckTests(SimpleTestCase):
    def test_health_returns_ok(self):
        response = self.client.get("/api/users/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"service": "user-service", "status": "ok"})


def make_user(role=Role.CANDIDATE, **overrides):
    data = {
        "id": uuid.uuid4(),
        "role": Role.objects.get(name=role),
        "email": f"{uuid.uuid4().hex[:8]}@example.com",
    }
    data.update(overrides)
    return User.objects.create(**data)


def make_candidate(**overrides):
    data = {"user": make_user(), "full_name": "Nguyễn Văn An"}
    data.update(overrides)
    return CandidateProfile.objects.create(**data)


class SeedDataTests(TestCase):
    """Migration 0002 đã chạy khi tạo database test."""

    def test_roles_seeded(self):
        self.assertEqual(
            list(Role.objects.values_list("name", flat=True)), ["candidate", "employer"]
        )

    def test_provinces_seeded(self):
        self.assertEqual(Province.objects.count(), 34)
        self.assertEqual(Province.objects.get(code="01").name, "Thành phố Hà Nội")
        self.assertEqual(Province.objects.get(code="22").name, "Thành phố Quảng Ninh")

    def test_wards_seeded(self):
        self.assertEqual(Ward.objects.count(), 3321)
        self.assertEqual(Ward.objects.filter(province__isnull=True).count(), 0)
        ba_dinh = Ward.objects.get(code="00004")
        self.assertEqual((ba_dinh.name, ba_dinh.province_id), ("Phường Ba Đình", "01"))
        sai_gon = Ward.objects.get(code="26740")
        self.assertEqual((sai_gon.name, sai_gon.province_id), ("Phường Sài Gòn", "79"))
        # Tỉnh nào cũng có xã/phường.
        self.assertFalse(Province.objects.filter(wards__isnull=True).exists())

    def test_ward_names_are_nfc_normalized(self):
        names = Ward.objects.values_list("name", flat=True)
        self.assertTrue(all(name == unicodedata.normalize("NFC", name) for name in names))
        self.assertEqual(Ward.objects.get(code="00385").name, "Xã Trung Giã")

    def test_seed_is_idempotent(self):
        before = (Role.objects.count(), Province.objects.count(), Ward.objects.count())
        seed_migration.seed(django_apps, None)
        after = (Role.objects.count(), Province.objects.count(), Ward.objects.count())
        self.assertEqual(before, after)


class UserModelTests(TestCase):
    def test_user_id_is_cognito_sub(self):
        sub = uuid.uuid4()
        user = make_user(id=sub)
        user.refresh_from_db()
        self.assertEqual(user.id, sub)
        self.assertTrue(user.is_active)
        self.assertIsNotNone(user.created_at)

    def test_email_is_unique(self):
        make_user(email="a@example.com")
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_user(email="a@example.com")

    def test_email_is_unique_case_insensitive(self):
        make_user(email="An@example.com")
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_user(email="an@EXAMPLE.com")

    def test_role_in_use_cannot_be_deleted(self):
        make_user()
        with self.assertRaises(ProtectedError):
            Role.objects.get(name=Role.CANDIDATE).delete()

    def test_deleting_user_removes_profiles_and_children(self):
        candidate = make_candidate()
        user = candidate.user
        WorkExperience.objects.create(
            candidate=candidate, company_name="ABC", job_title="Dev", start_date=date(2024, 1, 1)
        )
        CandidateSkill.objects.create(candidate=candidate, skill_id=1)
        UserAddress.objects.create(
            user=user,
            ward=Ward.objects.get(code="00004"),
            address_line_text1="Số 1 Hoàng Hoa Thám",
            full_address_text="Số 1 Hoàng Hoa Thám, Phường Ba Đình, Thành phố Hà Nội",
        )
        user.delete()
        self.assertFalse(CandidateProfile.objects.exists())
        self.assertFalse(WorkExperience.objects.exists())
        self.assertFalse(CandidateSkill.objects.exists())
        self.assertFalse(UserAddress.objects.exists())


class ProfileTests(TestCase):
    def test_candidate_phone_is_unique(self):
        make_candidate(phone_number="0901234567")
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_candidate(phone_number="0901234567")

    def test_candidates_without_phone_do_not_conflict(self):
        make_candidate(phone_number=None)
        make_candidate(phone_number=None)
        self.assertEqual(CandidateProfile.objects.filter(phone_number__isnull=True).count(), 2)

    def test_empty_phone_is_rejected_by_database(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_candidate(phone_number="")

    def test_empty_website_is_rejected_by_database(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            CompanyProfile.objects.create(
                user=make_user(Role.EMPLOYER), company_name="A", website=""
            )

    def test_serializer_rejects_empty_but_accepts_null(self):
        """ModelSerializer sinh từ model (như API Đợt 2) không nhận "" cho cột UNIQUE."""

        class CandidateSerializer(serializers.ModelSerializer):
            class Meta:
                model = CandidateProfile
                fields = ["full_name", "phone_number"]

        class CompanySerializer(serializers.ModelSerializer):
            class Meta:
                model = CompanyProfile
                fields = ["company_name", "website"]

        self.assertFalse(
            CandidateSerializer(data={"full_name": "An", "phone_number": ""}).is_valid()
        )
        self.assertTrue(
            CandidateSerializer(data={"full_name": "An", "phone_number": None}).is_valid()
        )
        self.assertFalse(CompanySerializer(data={"company_name": "A", "website": ""}).is_valid())
        self.assertTrue(CompanySerializer(data={"company_name": "A", "website": None}).is_valid())

    def test_negative_experience_years_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_candidate(experience_years=-1)

    def test_company_website_is_unique(self):
        CompanyProfile.objects.create(
            user=make_user(Role.EMPLOYER), company_name="A", website="https://a.vn"
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            CompanyProfile.objects.create(
                user=make_user(Role.EMPLOYER), company_name="B", website="https://a.vn"
            )


class WorkExperienceTests(TestCase):
    def setUp(self):
        self.candidate = make_candidate()

    def make(self, start, end):
        return WorkExperience.objects.create(
            candidate=self.candidate,
            company_name="Công ty ABC",
            job_title="Backend Developer",
            start_date=start,
            end_date=end,
        )

    def test_end_before_start_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.make(date(2024, 5, 1), date(2024, 4, 30))

    def test_end_equal_start_and_open_end_are_valid(self):
        self.make(date(2024, 5, 1), date(2024, 5, 1))
        self.make(date(2025, 1, 1), None)
        self.assertEqual(self.candidate.work_experiences.count(), 2)

    def test_column_is_user_id(self):
        self.assertEqual(WorkExperience._meta.get_field("candidate").column, "user_id")


class CandidateSkillTests(TestCase):
    def test_pair_is_unique(self):
        candidate = make_candidate()
        CandidateSkill.objects.create(candidate=candidate, skill_id=7, years_of_experience=2)
        with self.assertRaises(IntegrityError), transaction.atomic():
            CandidateSkill.objects.create(candidate=candidate, skill_id=7)

    def test_negative_years_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            CandidateSkill.objects.create(
                candidate=make_candidate(), skill_id=1, years_of_experience=-2
            )

    def test_drf_serializer_works_with_composite_pk(self):
        """Thử sớm cho PUT /me/skills: ModelSerializer many=True tạo, đọc, xóa được.

        Phải liệt kê fields: fields="__all__" sinh thêm trường "pk" của CompositePrimaryKey.
        """

        class SkillSerializer(serializers.ModelSerializer):
            class Meta:
                model = CandidateSkill
                fields = ["skill_id", "years_of_experience"]

        candidate = make_candidate()
        data = [{"skill_id": 1, "years_of_experience": 2}, {"skill_id": 5}]
        serializer = SkillSerializer(data=data, many=True)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save(candidate=candidate)

        self.assertTrue(CandidateSkill.objects.filter(pk=(candidate.pk, 1)).exists())
        self.assertEqual(
            SkillSerializer(candidate.skills.order_by("skill_id"), many=True).data,
            [
                {"skill_id": 1, "years_of_experience": 2},
                {"skill_id": 5, "years_of_experience": None},
            ],
        )
        candidate.skills.all().delete()
        self.assertFalse(candidate.skills.exists())


class AddressTests(TestCase):
    def test_ward_in_use_cannot_be_deleted(self):
        ward = Ward.objects.get(code="26740")
        UserAddress.objects.create(
            user=make_user(),
            ward=ward,
            address_line_text1="Số 2 Lê Duẩn",
            full_address_text="Số 2 Lê Duẩn, Phường Sài Gòn, Thành phố Hồ Chí Minh",
        )
        with self.assertRaises(ProtectedError):
            ward.delete()

    def test_province_with_wards_cannot_be_deleted(self):
        with self.assertRaises(ProtectedError):
            Province.objects.get(code="01").delete()
