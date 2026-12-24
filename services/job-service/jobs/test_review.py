from datetime import timedelta

from jobs.serializers import today
from jobs.test_api import ApiTestCase, make_job, payload


class ReviewTests(ApiTestCase):
    def test_submit_reject_resubmit_and_approve(self):
        owner = self.as_user()
        response = self.client.post("/api/jobs", payload(status="Pending"), format="json")
        self.assertEqual(response.status_code, 201)
        job = response.json()
        url = "/api/jobs/" + job["id"]
        self.assertEqual(job["status"], "Pending")
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get("/api/jobs").json()["count"], 0)
        self.assertEqual(self.client.patch(url, {"status": "Open"}, format="json").status_code, 400)
        self.as_user("admin")
        row = self.client.get("/api/jobs/admin?status=Pending").json()["results"][0]
        self.assertEqual(row["description"], job["description"])
        self.assertEqual(row["requirements"], job["requirements"])
        for reason in ("   ", "x" * 1001):
            self.assertEqual(
                self.client.post(url + "/reject", {"reason": reason}, format="json").status_code,
                400,
            )
        result = self.client.post(
            url + "/reject", {"reason": " Thiếu thông tin "}, format="json"
        ).json()
        self.assertEqual(result["status"], "Draft")
        self.as_user(sub=owner)
        mine = self.client.get("/api/jobs/mine/" + job["id"]).json()
        self.assertEqual(mine["rejection_reason"], "Thiếu thông tin")
        res = self.client.patch(url, {"status": "Open", "title": "Sửa"}, format="json")
        self.assertEqual(res.json()["status"], "Pending")
        self.assertIsNone(res.json()["rejection_reason"])
        self.as_user("admin")
        self.assertEqual(self.client.post(url + "/approve").json()["status"], "Open")
        self.assertEqual(
            self.client.post(url + "/reject", {"reason": "Lỗi"}, format="json").status_code, 400
        )
        self.anonymous()
        self.assertEqual(self.client.get(url).json()["title"], "Sửa")
        self.assertEqual(self.client.get("/api/jobs").json()["count"], 1)

    def test_only_admin_reviews(self):
        job = make_job(status="Pending")
        for action in ("approve", "reject"):
            url = f"/api/jobs/{job.pk}/{action}"
            for role in ("candidate", "employer", "admin,employer"):
                self.as_user(role)
                self.assertEqual(
                    self.client.post(url, {"reason": "X"}, format="json").status_code, 403
                )
            self.anonymous()
            self.assertEqual(self.client.post(url).status_code, 401)

    def test_edit_hides_open_job_and_cannot_publish_via_closed(self):
        job = make_job(self.as_user())
        url = f"/api/jobs/{job.pk}"
        for status in ("Closed", "Open"):
            res = self.client.patch(url, {"status": status, "description": "Sửa"}, format="json")
            self.assertEqual(res.status_code, 400 if status == "Closed" else 200)
        self.assertEqual(res.json()["status"], "Pending")
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get("/api/jobs").json()["count"], 0)
        self.as_user("admin")
        self.assertEqual(
            self.client.post(url + "/remove", {"reason": "X"}, format="json").status_code, 404
        )

    def test_owner_withdraws_pending_job_then_edits_and_resubmits(self):
        owner = self.as_user()
        # Tin quá hạn vẫn rút được, để sửa hạn nộp rồi gửi lại.
        job = make_job(owner, status="Pending", deadline=today() - timedelta(days=1))
        url = f"/api/jobs/{job.pk}"
        for body in ({"title": "Sửa"}, {"status": "Draft", "title": "Sửa"}, {"status": "Closed"}):
            self.assertEqual(self.client.patch(url, body, format="json").status_code, 400)
        self.as_user()
        self.assertEqual(
            self.client.patch(url, {"status": "Draft"}, format="json").status_code, 404
        )
        self.as_user(sub=owner)
        res = self.client.patch(url, {"status": "Draft"}, format="json")
        self.assertEqual((res.status_code, res.json()["status"]), (200, "Draft"))
        self.as_user("admin")
        self.assertEqual(self.client.post(url + "/approve").status_code, 400)
        self.as_user(sub=owner)
        body = {"status": "Pending", "title": "Sửa", "deadline": str(today())}
        res = self.client.patch(url, body, format="json")
        self.assertEqual((res.json()["status"], res.json()["title"]), ("Pending", "Sửa"))

    def test_expired_submission_must_be_rejected(self):
        job = make_job(status="Pending", deadline=today() - timedelta(days=1))
        self.as_user("admin")
        self.assertEqual(self.client.post(f"/api/jobs/{job.pk}/approve").status_code, 400)
