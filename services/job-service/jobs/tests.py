import importlib
import uuid
from decimal import Decimal
from unittest import skipUnless

from django.apps import apps as django_apps
from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.test import SimpleTestCase, TestCase

from jobs.models import (
    Currency,
    EmploymentType,
    Job,
    JobSkill,
    JobStatus,
    Province,
    Skill,
    WorkModel,
)

seed_migration = importlib.import_module("jobs.migrations.0003_seed_catalog")


class HealthCheckTests(SimpleTestCase):
    def test_health_returns_ok(self):
        response = self.client.get("/api/jobs/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"service": "job-service", "status": "ok"})


def make_job(**overrides):
    data = {
        "employer_id": uuid.uuid4(),
        "title": "Backend Developer",
        "description": "Phát triển API cho nền tảng tuyển dụng",
        "requirements": "Python, Django, PostgreSQL",
        "work_model": WorkModel.objects.get(name="hybrid"),
        "province": Province.objects.get(code="79"),
        "company_name": "Công ty TNHH ABC",
        "employment_type": EmploymentType.FULL_TIME,
    }
    data.update(overrides)
    return Job.objects.create(**data)


class SeedDataTests(TestCase):
    """Migration 0003 đã chạy khi tạo database test."""

    def test_provinces_seeded(self):
        self.assertEqual(Province.objects.count(), 34)
        self.assertEqual(Province.objects.get(code="01").name, "Thành phố Hà Nội")
        self.assertEqual(Province.objects.get(code="79").name, "Thành phố Hồ Chí Minh")
        # Lên thành phố trực thuộc trung ương năm 2026 (danhmuchanhchinh.nso.gov.vn).
        self.assertEqual(Province.objects.get(code="22").name, "Thành phố Quảng Ninh")

    def test_catalogs_seeded(self):
        self.assertEqual(set(Currency.objects.values_list("code", flat=True)), {"VND", "USD"})
        self.assertEqual(
            set(WorkModel.objects.values_list("name", flat=True)), {"onsite", "remote", "hybrid"}
        )
        self.assertTrue(Skill.objects.filter(slug="python", name="Python").exists())
        self.assertFalse(Skill.objects.filter(slug="").exists())

    def test_seed_is_idempotent(self):
        before = (Province.objects.count(), Currency.objects.count(), Skill.objects.count())
        seed_migration.seed(django_apps, None)
        after = (Province.objects.count(), Currency.objects.count(), Skill.objects.count())
        self.assertEqual(before, after)


class JobModelTests(TestCase):
    def test_create_job_with_defaults_and_skills(self):
        job = make_job()
        job.skills.add(Skill.objects.get(slug="python"), Skill.objects.get(slug="django"))

        job.refresh_from_db()
        self.assertEqual(job.status, JobStatus.DRAFT)
        self.assertIsInstance(job.id, uuid.UUID)
        self.assertEqual(set(job.skills.values_list("slug", flat=True)), {"python", "django"})
        self.assertEqual(Job.objects.filter(skills__slug="django").get(), job)

    def test_salary_with_currency_is_valid(self):
        job = make_job(
            salary_min=Decimal("15000000"),
            salary_max=Decimal("25000000"),
            currency=Currency.objects.get(code="VND"),
        )
        self.assertEqual(job.salary_max, Decimal("25000000"))

    def test_salary_min_greater_than_max_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_job(
                salary_min=Decimal("30000000"),
                salary_max=Decimal("20000000"),
                currency=Currency.objects.get(code="VND"),
            )

    def test_salary_without_currency_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_job(salary_min=Decimal("15000000"))

    def test_invalid_status_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_job(status="Published")

    def test_invalid_employment_type_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_job(employment_type="Freelance")

    def test_job_skill_pair_is_unique(self):
        job = make_job()
        skill = Skill.objects.get(slug="python")
        JobSkill.objects.create(job=job, skill=skill)
        with self.assertRaises(IntegrityError), transaction.atomic():
            JobSkill.objects.create(job=job, skill=skill)

    def test_deleting_job_removes_its_skills(self):
        job = make_job()
        job.skills.add(Skill.objects.get(slug="python"))
        job.delete()
        self.assertFalse(JobSkill.objects.exists())

    def test_skill_in_use_cannot_be_deleted(self):
        make_job().skills.add(Skill.objects.get(slug="python"))
        with self.assertRaises(ProtectedError):
            Skill.objects.get(slug="python").delete()


@skipUnless(connection.vendor == "postgresql", "search_vector chỉ có trên PostgreSQL")
class SearchVectorTests(TestCase):
    def test_search_vector_is_generated_and_matches(self):
        job = make_job(title="Kỹ sư Python", description="Xây dựng hệ thống", requirements="Django")
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT id FROM jobs WHERE search_vector @@ plainto_tsquery('simple', %s)",
                ["python django"],
            )
            self.assertEqual([row[0] for row in cursor.fetchall()], [job.id])

    def test_gin_index_exists(self):
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_jobs_search_vector'"
            )
            row = cursor.fetchone()
        self.assertIsNotNone(row)
        self.assertIn("gin", row[0].lower())
