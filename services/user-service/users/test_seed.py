"""Test lệnh nạp dữ liệu mẫu (việc 43)."""

from io import BytesIO, StringIO
from unittest import mock

from django.core.management import CommandError, call_command
from django.test import TestCase

from . import demo_data, job_client
from .job_client import JobServiceUnavailable
from .models import (
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Role,
    User,
    UserAddress,
    WorkExperience,
)

ALL_SLUGS = {slug for item in demo_data.CANDIDATES for slug, _ in item["skills"]}
FAKE_CATALOG = {slug: index for index, slug in enumerate(sorted(ALL_SLUGS), start=1)}


def run(*args, catalog=FAKE_CATALOG):
    out = StringIO()
    with mock.patch("users.management.commands.seed_demo_users.fetch_skill_ids") as fetch:
        fetch.return_value = catalog
        call_command("seed_demo_users", *args, stdout=out)
    return out.getvalue()


class SeedDemoUsersTests(TestCase):
    def test_creates_employers_and_candidates(self):
        run()
        self.assertEqual(CompanyProfile.objects.count(), len(demo_data.EMPLOYERS))
        self.assertEqual(CandidateProfile.objects.count(), len(demo_data.CANDIDATES))
        self.assertEqual(User.objects.filter(role__name=Role.EMPLOYER).count(), 7)
        self.assertEqual(User.objects.filter(role__name=Role.CANDIDATE).count(), 10)
        self.assertEqual(UserAddress.objects.count(), len(demo_data.CANDIDATES))
        skills = CandidateSkill.objects.filter(candidate_id=demo_data.CANDIDATES[0]["id"])
        self.assertEqual(skills.count(), 4)
        self.assertEqual(WorkExperience.objects.filter(job_title="Lễ tân").count(), 1)

    def test_rerun_does_not_duplicate(self):
        run()
        before = [m.objects.count() for m in (User, CandidateSkill, WorkExperience, UserAddress)]
        run()
        after = [m.objects.count() for m in (User, CandidateSkill, WorkExperience, UserAddress)]
        self.assertEqual(before, after)

    def test_clear_removes_only_demo_data(self):
        role = Role.objects.get(name=Role.CANDIDATE)
        real = User.objects.create(
            id="00000000-0000-4000-8000-0000000000aa", role=role, email="that@example.com"
        )
        run()
        run("--clear")
        self.assertEqual([str(pk) for pk in User.objects.values_list("pk", flat=True)], [real.id])
        self.assertEqual(CandidateSkill.objects.count(), 0)

    def test_skip_skills_does_not_call_job_service(self):
        with mock.patch("users.management.commands.seed_demo_users.fetch_skill_ids") as fetch:
            call_command("seed_demo_users", "--skip-skills", stdout=StringIO())
        fetch.assert_not_called()
        self.assertEqual(CandidateSkill.objects.count(), 0)
        self.assertEqual(CandidateProfile.objects.count(), len(demo_data.CANDIDATES))

    def test_job_service_down_fails_clearly(self):
        with mock.patch(
            "users.management.commands.seed_demo_users.fetch_skill_ids",
            side_effect=JobServiceUnavailable,
        ):
            with self.assertRaisesMessage(CommandError, "--skip-skills"):
                call_command("seed_demo_users", stdout=StringIO())
        self.assertEqual(User.objects.count(), 0)

    def test_unknown_skill_slug_rolls_back(self):
        catalog = {k: v for k, v in FAKE_CATALOG.items() if k != "barista"}
        with self.assertRaisesMessage(CommandError, "barista"):
            run(catalog=catalog)
        self.assertEqual(User.objects.count(), 0)

    def test_unique_fields_are_distinct(self):
        for key in ("phone_number", "email"):
            values = [item[key] for item in demo_data.CANDIDATES]
            self.assertEqual(len(values), len(set(values)), key)
        websites = [item["website"] for item in demo_data.EMPLOYERS]
        self.assertEqual(len(websites), len(set(websites)))

    def test_employer_ids_match_job_service(self):
        # Giữ đồng bộ với EMPLOYERS của job-service (jobs/demo_data.py).
        self.assertEqual(
            [(e["id"], e["company_name"]) for e in demo_data.EMPLOYERS],
            [
                ("5eed0000-0000-4000-8000-0000000000e1", "Công ty TNHH Phần mềm Hoa Sen"),
                ("5eed0000-0000-4000-8000-0000000000e2", "Công ty CP Công nghệ Vạn Xuân"),
                ("5eed0000-0000-4000-8000-0000000000e3", "Công ty CP Thương mại Đại Phát"),
                ("5eed0000-0000-4000-8000-0000000000e4", "Công ty TNHH Truyền thông Sóng Xanh"),
                ("5eed0000-0000-4000-8000-0000000000e5", "Công ty CP Kiểm toán và Tư vấn An Tâm"),
                (
                    "5eed0000-0000-4000-8000-0000000000e6",
                    "Công ty CP Cơ khí và Vận tải Trường Giang",
                ),
                ("5eed0000-0000-4000-8000-0000000000e7", "Tập đoàn Khách sạn Ngọc Lan"),
            ],
        )


class FetchSkillIdsTests(TestCase):
    def test_maps_slug_to_id(self):
        body = BytesIO(b'[{"id": 3, "name": "Excel", "slug": "excel"}]')
        with mock.patch("users.job_client.urlopen", return_value=body):
            self.assertEqual(job_client.fetch_skill_ids(), {"excel": 3})

    def test_bad_payload_raises_unavailable(self):
        with mock.patch("users.job_client.urlopen", return_value=BytesIO(b'[{"id": 1}]')):
            with self.assertRaises(JobServiceUnavailable):
                job_client.fetch_skill_ids()

    def test_connection_error_raises_unavailable(self):
        with mock.patch("users.job_client.urlopen", side_effect=OSError("down")):
            with self.assertRaises(JobServiceUnavailable):
                job_client.fetch_skill_ids()
