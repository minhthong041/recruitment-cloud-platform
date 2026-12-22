"""Test API admin gỡ tin vi phạm (việc 71)."""

import uuid

from jobs.models import Job, JobStatus
from jobs.test_api import ApiTestCase, make_job, payload

REASON = {"reason": "Nội dung lừa đảo"}


class RemoveJobTests(ApiTestCase):
    def remove(self, job, data=REASON):
        return self.client.post(f"/api/jobs/{job.pk}/remove", data, format="json")

    def test_admin_removes_open_job(self):
        job = make_job(skills=["python"])
        self.as_user("admin")
        response = self.remove(job)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "Removed")
        self.assertEqual(body["removed_reason"], "Nội dung lừa đảo")
        job.refresh_from_db()
        self.assertIsNotNone(job.removed_at)

    def test_removed_job_disappears_from_search_detail_and_internal(self):
        job = make_job(title="Zebra Tester")
        self.as_user("admin")
        self.remove(job)
        self.anonymous()
        self.assertEqual(self.client.get("/api/jobs").json()["count"], 0)
        self.assertEqual(self.client.get("/api/jobs", {"q": "Zebra"}).json()["count"], 0)
        self.assertEqual(self.client.get(f"/api/jobs/{job.pk}").status_code, 404)

    def test_owner_sees_reason_but_cannot_reopen_or_edit(self):
        owner = self.as_user()
        job = make_job(owner)
        self.as_user("admin")
        self.remove(job)
        self.as_user(sub=owner)
        mine = self.client.get(f"/api/jobs/mine/{job.pk}").json()
        self.assertEqual((mine["status"], mine["removed_reason"]), ("Removed", "Nội dung lừa đảo"))
        for data in ({"status": "Open"}, {"status": "Closed"}, {"title": "Mới"}):
            response = self.client.patch(f"/api/jobs/{job.pk}", data, format="json")
            self.assertEqual(response.status_code, 400, data)
        job.refresh_from_db()
        self.assertEqual(job.status, JobStatus.REMOVED)

    def test_employer_cannot_set_removed_status(self):
        owner = self.as_user()
        job = make_job(owner)
        response = self.client.patch(f"/api/jobs/{job.pk}", {"status": "Removed"}, format="json")
        self.assertEqual(response.status_code, 400)
        response = self.client.post("/api/jobs", payload(status="Removed"), format="json")
        self.assertEqual(response.status_code, 400)

    def test_other_roles_get_403(self):
        job = make_job()
        for groups in ("employer", "candidate", "none"):
            self.as_user(groups)
            self.assertEqual(self.remove(job).status_code, 403, groups)
        self.as_user(None)
        self.assertEqual(self.remove(job).status_code, 403)
        job.refresh_from_db()
        self.assertEqual(job.status, JobStatus.OPEN)

    def test_anonymous_gets_401(self):
        self.anonymous()
        self.assertEqual(self.remove(make_job()).status_code, 401)

    def test_reason_is_required(self):
        job = make_job()
        self.as_user("admin")
        for data in ({}, {"reason": ""}, {"reason": "   "}):
            self.assertEqual(self.remove(job, data).status_code, 400, data)
        job.refresh_from_db()
        self.assertEqual(job.status, JobStatus.OPEN)

    def test_removing_twice_and_missing_or_draft(self):
        self.as_user("admin")
        job = make_job()
        self.assertEqual(self.remove(job).status_code, 200)
        self.assertEqual(self.remove(job).status_code, 400)
        self.assertEqual(self.remove(make_job(status=JobStatus.DRAFT)).status_code, 404)
        self.assertEqual(
            self.client.post(f"/api/jobs/{uuid.uuid4()}/remove", REASON, format="json").status_code,
            404,
        )

    def test_closed_job_can_be_removed(self):
        self.as_user("admin")
        job = make_job(status=JobStatus.CLOSED)
        self.assertEqual(self.remove(job).status_code, 200)
        self.assertEqual(Job.objects.get(pk=job.pk).status, JobStatus.REMOVED)
