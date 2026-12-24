"""Test API danh sách tin cho quản trị viên (việc 81)."""

import unicodedata
from datetime import timedelta

from django.utils import timezone

from jobs.models import JobStatus
from jobs.test_api import ApiTestCase, make_job, stagger

URL = "/api/jobs/admin"


class AdminJobListTests(ApiTestCase):
    def ids(self, **params):
        response = self.client.get(URL, params)
        self.assertEqual(response.status_code, 200, response.content)
        return [item["id"] for item in response.json()["results"]]

    def test_lists_every_status_of_every_employer_newest_first(self):
        jobs = [make_job(status=value) for value in JobStatus.values]
        expired = make_job(deadline=timezone.localdate() - timedelta(days=1))
        stagger(*jobs, expired)
        self.as_user("admin")
        self.assertEqual(self.ids(), [str(job.pk) for job in reversed([*jobs, expired])])

    def test_row_has_employer_and_removal_info(self):
        removed_at = timezone.now()
        job = make_job(
            status=JobStatus.REMOVED, removed_reason="Nội dung lừa đảo", removed_at=removed_at
        )
        make_job(status=JobStatus.OPEN)
        self.as_user("admin")
        row = self.client.get(URL, {"status": "Removed"}).json()["results"][0]
        self.assertEqual(row["employer_id"], str(job.employer_id))
        self.assertEqual(row["removed_reason"], "Nội dung lừa đảo")
        self.assertIsNotNone(row["removed_at"])
        row = self.client.get(URL, {"status": "Open"}).json()["results"][0]
        self.assertIsNone(row["removed_reason"])
        self.assertIsNone(row["removed_at"])

    def test_filter_by_status(self):
        jobs = {value: make_job(status=value) for value in JobStatus.values}
        self.as_user("admin")
        for value, job in jobs.items():
            with self.subTest(status=value):
                self.assertEqual(self.ids(status=value), [str(job.pk)])
        self.assertEqual(len(self.ids(status="")), len(JobStatus.values))

    def test_q_matches_title_or_company_ignoring_case(self):
        by_title = make_job(title="Zebra Tester", company_name="Công ty ABC")
        by_company = make_job(title="Kế toán", company_name="Zebra Việt Nam")
        make_job(title="Kế toán", company_name="Công ty ABC", description="zebra")
        self.as_user("admin")
        self.assertCountEqual(self.ids(q="zEBRA"), [str(by_title.pk), str(by_company.pk)])
        self.assertEqual(self.ids(q=" việt nam "), [str(by_company.pk)])
        decomposed = unicodedata.normalize("NFD", "Việt")
        self.assertEqual(self.ids(q=decomposed), [str(by_company.pk)])
        self.assertEqual(self.ids(q="không có"), [])
        self.assertEqual(len(self.ids(q="")), 3)

    def test_q_treats_wildcards_literally(self):
        job = make_job(title="Thưởng 100% lương")
        make_job(title="Thưởng 100 triệu")
        self.as_user("admin")
        self.assertEqual(self.ids(q="100%"), [str(job.pk)])

    def test_q_combines_with_status(self):
        make_job(title="Zebra", status=JobStatus.OPEN)
        closed = make_job(title="Zebra", status=JobStatus.CLOSED)
        make_job(title="Khác", status=JobStatus.CLOSED)
        self.as_user("admin")
        self.assertEqual(self.ids(q="zebra", status="Closed"), [str(closed.pk)])

    def test_pagination_keeps_filters_in_relative_links(self):
        for _ in range(3):
            make_job(title="Zebra")
        self.as_user("admin")
        first = self.client.get(URL, {"q": "Zebra", "page_size": 2}).json()
        self.assertEqual((first["count"], len(first["results"])), (3, 2))
        self.assertIsNone(first["previous"])
        self.assertTrue(first["next"].startswith(f"{URL}?"), first["next"])
        second = self.client.get(first["next"]).json()
        self.assertEqual((second["count"], len(second["results"])), (3, 1))
        self.assertIsNone(second["next"])

    def test_invalid_params(self):
        self.as_user("admin")
        self.assertEqual(self.client.get(URL, {"status": "Deleted"}).status_code, 400)
        self.assertEqual(self.client.get(URL, {"q": "a" * 201}).status_code, 400)
        self.assertEqual(self.client.get(URL, {"page": 99}).status_code, 404)

    def test_query_count_does_not_grow_with_rows(self):
        for _ in range(5):
            make_job(skills=["python"])
        self.as_user("admin")
        with self.assertNumQueries(3):  # đếm, tin (kèm bảng tham chiếu), kỹ năng
            self.client.get(URL)

    def test_other_roles_get_403_and_anonymous_401(self):
        for groups in ("employer", "candidate", "none", None, "employer,admin"):
            self.as_user(groups)
            self.assertEqual(self.client.get(URL).status_code, 403, groups)
        self.anonymous()
        self.assertEqual(self.client.get(URL).status_code, 401)
