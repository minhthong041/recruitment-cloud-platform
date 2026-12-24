"""Test API thống kê tin cho quản trị viên (việc 77)."""

from jobs.models import JobStatus
from jobs.test_api import ApiTestCase, make_job


class JobStatsTests(ApiTestCase):
    def test_admin_gets_counts_by_status(self):
        make_job()
        make_job()
        make_job(status=JobStatus.CLOSED)
        make_job(status=JobStatus.REMOVED)
        self.as_user("admin")
        response = self.client.get("/api/jobs/stats")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "total": 4,
                "by_status": {"Draft": 0, "Pending": 0, "Open": 2, "Closed": 1, "Removed": 1},
            },
        )

    def test_empty_database_returns_zeros(self):
        self.as_user("admin")
        body = self.client.get("/api/jobs/stats").json()
        self.assertEqual(body["total"], 0)
        self.assertEqual(set(body["by_status"]), set(JobStatus.values))

    def test_other_roles_get_403_and_anonymous_401(self):
        for groups in ("employer", "candidate", "none", None):
            self.as_user(groups)
            self.assertEqual(self.client.get("/api/jobs/stats").status_code, 403, groups)
        self.anonymous()
        self.assertEqual(self.client.get("/api/jobs/stats").status_code, 401)
