"""Test lệnh nạp dữ liệu mẫu (việc 43) và migration kỹ năng ngoài IT."""

from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from . import demo_data
from .models import Job, JobSkill, JobStatus, Skill


def run(*args):
    out = StringIO()
    call_command("seed_demo_jobs", *args, stdout=out)
    return out.getvalue()


class SeedMigrationTests(TestCase):
    def test_non_it_skills_are_in_catalog(self):
        slugs = set(Skill.objects.values_list("slug", flat=True))
        for slug in ["sales-b2b", "digital-marketing", "accounting", "recruitment", "autocad"]:
            self.assertIn(slug, slugs)
        # Kỹ năng IT cũ vẫn còn nguyên, không bị migration mới ghi đè.
        self.assertIn("python", slugs)


class SeedDemoJobsTests(TestCase):
    def test_creates_open_jobs_across_sectors(self):
        run()
        jobs = Job.objects.filter(employer_id__in=[e["id"] for e in demo_data.EMPLOYERS])
        self.assertGreaterEqual(jobs.count(), 50)
        self.assertEqual(jobs.exclude(status=JobStatus.OPEN).count(), 0)
        sectors = {e["sector"] for e in demo_data.EMPLOYERS if jobs.filter(employer_id=e["id"])}
        self.assertGreaterEqual(len(sectors), 4)
        for job in jobs:
            self.assertTrue(job.skills.exists(), job.title)
            self.assertIsNotNone(job.deadline)
            self.assertIsNotNone(job.province_id)
            self.assertLessEqual(job.salary_min, job.salary_max)

    def test_rerun_does_not_duplicate(self):
        run()
        before = (Job.objects.count(), JobSkill.objects.count())
        self.assertIn("tạo mới 0", run())
        self.assertEqual((Job.objects.count(), JobSkill.objects.count()), before)

    def test_clear_removes_only_demo_data(self):
        other = Job.objects.create(
            employer_id="00000000-0000-4000-8000-0000000000aa",
            title="Tin thật",
            description="d",
            requirements="r",
            work_model_id=1,
            province_id="01",
            company_name="Thật",
            employment_type="FullTime",
        )
        run()
        run("--clear")
        self.assertEqual(list(Job.objects.values_list("pk", flat=True)), [other.pk])
        self.assertEqual(JobSkill.objects.count(), 0)

    def test_titles_are_unique_per_employer(self):
        # Khóa chạy lại là (employer_id, title): trùng tiêu đề sẽ làm hai tin gộp thành một.
        for index, jobs in demo_data.JOBS.items():
            titles = [job[0] for job in jobs]
            self.assertEqual(len(titles), len(set(titles)), demo_data.EMPLOYERS[index])

    def test_employer_ids_match_user_service(self):
        # Giữ đồng bộ với EMPLOYERS của user-service (users/demo_data.py).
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
