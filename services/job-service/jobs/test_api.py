"""Test API job-service (việc 20). Danh tính gửi qua header x-user-* như API Gateway ghi."""

import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock, skipUnless

from django.db import connection
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from jobs import user_client
from jobs.models import Currency, Job, JobSkill, JobStatus, Province, Skill, WorkModel
from jobs.serializers import today
from jobs.user_client import CompanyInfo

COMPANY = CompanyInfo(company_name="Công ty ABC", logo_key=None)


def make_job(owner=None, skills=(), **overrides):
    data = {
        "employer_id": owner or uuid.uuid4(),
        "title": "Backend Developer",
        "description": "Phát triển API",
        "requirements": "Python, Django",
        "work_model": WorkModel.objects.get(name="hybrid"),
        "province": Province.objects.get(code="01"),
        "company_name": "Công ty ABC",
        "employment_type": "FullTime",
        "status": JobStatus.OPEN,
    }
    data.update(overrides)
    job = Job.objects.create(**data)
    for slug in skills:
        JobSkill.objects.create(job=job, skill=Skill.objects.get(slug=slug))
    return job


def stagger(*jobs):
    """Gán created_at tăng dần theo thứ tự truyền vào (SQLite hay trùng timestamp)."""
    base = timezone.now() - timedelta(minutes=len(jobs))
    for index, job in enumerate(jobs):
        Job.objects.filter(pk=job.pk).update(created_at=base + timedelta(minutes=index))


def payload(**overrides):
    data = {
        "title": "Backend Developer",
        "description": "Phát triển API",
        "requirements": "Python, Django",
        "work_model": "hybrid",
        "employment_type": "FullTime",
        "province_code": "01",
    }
    data.update(overrides)
    return data


class ApiTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        patcher = mock.patch("jobs.user_client.fetch_company", return_value=COMPANY)
        self.fetch_company = patcher.start()
        self.addCleanup(patcher.stop)

    def as_user(self, groups="employer", sub=None):
        sub = sub or uuid.uuid4()
        headers = {"HTTP_X_USER_SUB": str(sub)}
        if groups is not None:
            headers["HTTP_X_USER_GROUPS"] = groups
        self.client.credentials(**headers)
        return sub

    def anonymous(self):
        self.client.credentials()


class IdentityTests(ApiTestCase):
    def test_post_without_identity_is_401(self):
        response = self.client.post("/api/jobs", payload(), format="json")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "Chưa đăng nhập."})

    def test_invalid_sub_is_401(self):
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid", HTTP_X_USER_GROUPS="employer")
        self.assertEqual(self.client.get("/api/jobs/mine").status_code, 401)

    def test_only_employer_group_allowed(self):
        for groups in ["candidate", "none", None, "candidate,employer", "[candidate employer]"]:
            self.as_user(groups)
            for method, url in [
                (self.client.post, "/api/jobs"),
                (self.client.get, "/api/jobs/mine"),
                (self.client.get, f"/api/jobs/mine/{uuid.uuid4()}"),
                (self.client.patch, f"/api/jobs/{make_job().pk}"),
            ]:
                kwargs = {} if method == self.client.get else {"data": {}, "format": "json"}
                self.assertEqual(method(url, **kwargs).status_code, 403, (groups, url))

    def test_public_routes_ignore_identity_headers(self):
        self.client.credentials(HTTP_X_USER_SUB="not-a-uuid")
        job = make_job()
        for url in [
            "/api/jobs",
            f"/api/jobs/{job.pk}",
            "/api/jobs/skills",
            "/api/jobs/provinces",
            "/api/jobs/currencies",
            "/api/jobs/work-models",
            "/api/jobs/health",
        ]:
            self.assertEqual(self.client.get(url).status_code, 200, url)


class CatalogTests(ApiTestCase):
    def test_skills_all_and_by_ids(self):
        body = self.client.get("/api/jobs/skills").json()
        self.assertEqual(len(body), Skill.objects.count())
        self.assertEqual(set(body[0]), {"id", "name", "slug"})
        python = Skill.objects.get(slug="python")
        django = Skill.objects.get(slug="django")
        response = self.client.get(f"/api/jobs/skills?ids={python.id},{django.id},999999")
        self.assertEqual({s["slug"] for s in response.json()}, {"python", "django"})

    def test_skills_huge_ids_do_not_crash(self):
        python = Skill.objects.get(slug="python")
        response = self.client.get(f"/api/jobs/skills?ids={python.id},99999999999999999999,0,-3")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([s["slug"] for s in response.json()], ["python"])

    def test_skills_invalid_ids(self):
        response = self.client.get("/api/jobs/skills?ids=1,abc")
        self.assertEqual(response.status_code, 400)
        self.assertIn("ids", response.json())

    def test_other_catalogs(self):
        provinces = self.client.get("/api/jobs/provinces").json()
        self.assertEqual(len(provinces), Province.objects.count())
        self.assertEqual(set(provinces[0]), {"code", "name"})
        currencies = self.client.get("/api/jobs/currencies").json()
        self.assertEqual({c["code"] for c in currencies}, {"VND", "USD"})
        work_models = self.client.get("/api/jobs/work-models").json()
        self.assertEqual({w["name"] for w in work_models}, {"onsite", "remote", "hybrid"})


class CreateJobTests(ApiTestCase):
    def post(self, **overrides):
        return self.client.post("/api/jobs", payload(**overrides), format="json")

    def test_create_draft_by_default(self):
        sub = self.as_user()
        self.fetch_company.return_value = CompanyInfo("Công ty ABC", "logos/x/y.png")
        python = Skill.objects.get(slug="python")
        response = self.post(
            salary_min="15000000",
            salary_max="25000000.50",
            currency="VND",
            deadline=str(today() + timedelta(days=30)),
            skill_ids=[python.id],
        )
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body["status"], "Draft")
        self.assertEqual(body["employer_id"], str(sub))
        self.assertEqual(body["company_name"], "Công ty ABC")
        self.assertEqual(body["company_logo_key"], "logos/x/y.png")
        self.assertEqual(body["salary_min"], "15000000.00")
        self.assertEqual(body["salary_max"], "25000000.50")
        self.assertEqual(body["currency"], "VND")
        self.assertEqual(body["work_model"], "hybrid")
        self.assertEqual(body["province"], {"code": "01", "name": "Thành phố Hà Nội"})
        self.assertEqual([s["slug"] for s in body["skills"]], ["python"])
        self.assertEqual(body["updated_at"], body["created_at"])
        self.assertEqual(body["description"], "Phát triển API")
        self.fetch_company.assert_called_once_with(sub)

    def test_legacy_open_submits_for_review(self):
        self.as_user()
        body = self.post(status="Open").json()
        self.assertEqual(body["status"], "Pending")
        self.assertIsNone(body["salary_min"])
        self.assertIsNone(body["currency"])
        self.assertIsNone(body["deadline"])
        self.assertEqual(body["skills"], [])

    def test_cannot_create_closed(self):
        self.as_user()
        response = self.post(status="Closed")
        self.assertEqual(response.status_code, 400)
        self.assertIn("status", response.json())

    def test_required_fields(self):
        self.as_user()
        response = self.client.post("/api/jobs", {}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            set(response.json()),
            {
                "title",
                "description",
                "requirements",
                "work_model",
                "employment_type",
                "province_code",
            },
        )
        self.fetch_company.assert_not_called()

    def test_blank_text_rejected(self):
        self.as_user()
        response = self.post(title="  ", description="")
        self.assertEqual(set(response.json()), {"title", "description"})

    def test_salary_rules(self):
        self.as_user()
        cases = {
            "min_gt_max": (
                {"salary_min": "20", "salary_max": "10", "currency": "VND"},
                "salary_max",
            ),
            "no_currency": ({"salary_min": "10"}, "currency"),
            "only_max_no_currency": ({"salary_max": "10"}, "currency"),
            "negative": ({"salary_min": "-1", "currency": "VND"}, "salary_min"),
            "too_big": ({"salary_max": "10000000000000000", "currency": "VND"}, "salary_max"),
        }
        for name, (data, field) in cases.items():
            response = self.post(**data)
            self.assertEqual(response.status_code, 400, name)
            self.assertIn(field, response.json(), name)
        self.assertEqual(Job.objects.count(), 0)

    def test_equal_salary_bounds_ok(self):
        self.as_user()
        response = self.post(salary_min="10", salary_max="10", currency="USD")
        self.assertEqual(response.status_code, 201)

    def test_unknown_catalog_values(self):
        self.as_user()
        response = self.post(currency="EUR", work_model="space", province_code="999")
        self.assertEqual(set(response.json()), {"currency", "work_model", "province_code"})
        response = self.post(employment_type="Freelance")
        self.assertIn("employment_type", response.json())

    def test_deadline(self):
        self.as_user()
        past = str(today() - timedelta(days=1))
        self.assertIn("deadline", self.post(deadline=past).json())
        self.assertEqual(self.post(deadline=str(today())).status_code, 201)
        self.assertEqual(self.post(deadline=None).status_code, 201)

    def test_skill_ids(self):
        self.as_user()
        python = Skill.objects.get(slug="python").id
        self.assertIn("skill_ids", self.post(skill_ids=[python, python]).json())
        self.assertIn("skill_ids", self.post(skill_ids=[python, 999999]).json())
        self.assertIn("skill_ids", self.post(skill_ids=list(range(1, 22))).json())
        self.assertIn("skill_ids", self.post(skill_ids=[0]).json())
        self.assertIn("skill_ids", self.post(skill_ids=[99999999999999999999]).json())
        self.assertIn("skill_ids", self.post(skill_ids=[2**31]).json())
        self.assertEqual(Job.objects.count(), 0)

    def test_no_company_profile_returns_400(self):
        self.as_user()
        self.fetch_company.return_value = None
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertIn("công ty", response.json()["detail"])
        self.assertEqual(Job.objects.count(), 0)

    def test_user_service_down_returns_503_and_creates_nothing(self):
        self.as_user()
        self.fetch_company.side_effect = user_client.UserServiceUnavailable
        response = self.post()
        self.assertEqual(response.status_code, 503)
        self.assertIn("thử lại sau", response.json()["detail"])
        self.assertEqual(Job.objects.count(), 0)

    def test_non_json_object_body(self):
        self.as_user()
        response = self.client.post("/api/jobs", [1, 2], format="json")
        self.assertEqual(response.status_code, 400)


class ListJobsTests(ApiTestCase):
    def get(self, query=""):
        response = self.client.get(f"/api/jobs{query}")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def ids(self, query=""):
        return {job["id"] for job in self.get(query)["results"]}

    def test_only_open_and_not_expired(self):
        open_job = make_job()
        make_job(status=JobStatus.DRAFT)
        make_job(status=JobStatus.CLOSED)
        make_job(deadline=today() - timedelta(days=1))
        due_today = make_job(deadline=today())
        future = make_job(deadline=today() + timedelta(days=5))
        self.assertEqual(self.ids(), {str(open_job.pk), str(due_today.pk), str(future.pk)})

    def test_summary_has_no_long_text(self):
        make_job(skills=["python"])
        job = self.get()["results"][0]
        self.assertNotIn("description", job)
        self.assertNotIn("requirements", job)
        self.assertEqual(job["skills"][0]["slug"], "python")

    def test_newest_first(self):
        first, second, third = make_job(), make_job(), make_job()
        stagger(first, second, third)
        ids = [job["id"] for job in self.get()["results"]]
        self.assertEqual(ids, [str(third.pk), str(second.pk), str(first.pk)])

    def test_filter_province_work_model_employment_employer(self):
        hanoi = make_job()
        hcm = make_job(province=Province.objects.get(code="79"))
        remote = make_job(work_model=WorkModel.objects.get(name="remote"))
        intern = make_job(employment_type="Internship")
        self.assertEqual(self.ids("?province_code=79"), {str(hcm.pk)})
        self.assertEqual(self.ids("?work_model=remote"), {str(remote.pk)})
        self.assertEqual(self.ids("?employment_type=Internship"), {str(intern.pk)})
        self.assertEqual(self.ids(f"?employer_id={hanoi.employer_id}"), {str(hanoi.pk)})
        self.assertEqual(len(self.ids("?province_code=&work_model=")), 4)

    def test_filter_skills_any_match_no_duplicates(self):
        both = make_job(skills=["python", "django"])
        only_java = make_job(skills=["java"])
        make_job()
        results = self.get("?skills=python,django")["results"]
        self.assertEqual([job["id"] for job in results], [str(both.pk)])
        self.assertEqual(self.get("?skills=python,java")["count"], 2)
        self.assertEqual(self.ids("?skills=Java"), {str(only_java.pk)})
        self.assertEqual(self.get("?skills=khong-co")["count"], 0)

    def test_filter_salary_min(self):
        vnd = Currency.objects.get(code="VND")
        usd = Currency.objects.get(code="USD")
        no_salary = make_job()
        high = make_job(salary_min=20_000_000, salary_max=30_000_000, currency=vnd)
        low = make_job(salary_min=5_000_000, salary_max=10_000_000, currency=vnd)
        edge = make_job(salary_min=5_000_000, salary_max=15_000_000, currency=vnd)
        open_ended = make_job(salary_min=1_000_000, currency=vnd)
        only_max_low = make_job(salary_max=8_000_000, currency=vnd)
        dollars = make_job(salary_min=2000, salary_max=3000, currency=usd)
        self.assertEqual(
            self.ids("?salary_min=15000000"),
            {str(j.pk) for j in (no_salary, high, edge, open_ended)},
        )
        self.assertNotIn(str(low.pk), self.ids("?salary_min=15000000"))
        self.assertNotIn(str(only_max_low.pk), self.ids("?salary_min=15000000"))
        self.assertNotIn(str(dollars.pk), self.ids("?salary_min=15000000"))
        self.assertEqual(
            self.ids("?salary_min=1000&currency=USD"), {str(no_salary.pk), str(dollars.pk)}
        )

    def test_filters_combine_with_and(self):
        match = make_job(skills=["python"], province=Province.objects.get(code="79"))
        make_job(skills=["python"])
        make_job(province=Province.objects.get(code="79"))
        self.assertEqual(self.ids("?skills=python&province_code=79"), {str(match.pk)})

    def test_invalid_filters_return_400(self):
        for query in [
            "employment_type=Freelance",
            "salary_min=abc",
            "salary_min=-5",
            "employer_id=not-a-uuid",
        ]:
            response = self.client.get(f"/api/jobs?{query}")
            self.assertEqual(response.status_code, 400, query)

    def test_pagination_with_relative_links(self):
        for _ in range(5):
            make_job()
        first = self.get("?page_size=2")
        self.assertEqual(first["count"], 5)
        self.assertEqual(len(first["results"]), 2)
        self.assertIsNone(first["previous"])
        self.assertTrue(first["next"].startswith("/api/jobs?"))
        self.assertNotIn("http", first["next"])
        self.assertIn("page=2", first["next"])
        second = self.client.get(first["next"]).json()
        self.assertEqual(len(second["results"]), 2)
        self.assertEqual(second["previous"], "/api/jobs?page_size=2")
        last = self.client.get(second["next"]).json()
        self.assertEqual(len(last["results"]), 1)
        self.assertIsNone(last["next"])
        seen = {j["id"] for p in (first, second, last) for j in p["results"]}
        self.assertEqual(len(seen), 5)

    def test_page_size_is_capped_at_50(self):
        make_job()
        paginated = self.client.get("/api/jobs?page_size=500")
        self.assertEqual(paginated.status_code, 200)

    def test_page_out_of_range_is_404(self):
        self.assertEqual(self.client.get("/api/jobs?page=9").status_code, 404)


class SearchJobsTests(ApiTestCase):
    def search(self, query):
        response = self.client.get(f"/api/jobs{query}")
        self.assertEqual(response.status_code, 200, response.content)
        return [job["id"] for job in response.json()["results"]]

    def test_q_matches_title_description_and_requirements(self):
        by_title = make_job(title="Senior Golang Engineer")
        by_desc = make_job(title="Dev", description="Làm việc với Golang")
        by_req = make_job(title="Dev 2", requirements="Biết golang")
        make_job(title="Frontend Developer")
        found = set(self.search("?q=golang"))
        self.assertEqual(found, {str(by_title.pk), str(by_desc.pk), str(by_req.pk)})

    def test_q_all_words_must_match_and_is_case_insensitive(self):
        job = make_job(title="Python Django Developer")
        make_job(title="Python Tester", requirements="Kiểm thử")
        self.assertEqual(self.search("?q=DJANGO%20python"), [str(job.pk)])

    def test_q_with_special_characters_does_not_error(self):
        make_job()
        self.assertEqual(self.search("?q=%27%3B%20%26%20%7C%20!%20%3A*"), self.search("?q="))

    def test_blank_q_means_no_search(self):
        make_job()
        self.assertEqual(len(self.search("?q=")), 1)
        self.assertEqual(len(self.search("?q=%20%20")), 1)

    def test_q_combines_with_filters(self):
        hanoi = make_job(title="Python Dev")
        make_job(title="Python Dev", province=Province.objects.get(code="79"))
        self.assertEqual(self.search("?q=python&province_code=01"), [str(hanoi.pk)])

    def test_invalid_ordering_is_400(self):
        self.assertEqual(self.client.get("/api/jobs?ordering=bad").status_code, 400)

    def test_salary_desc_puts_unpaid_last(self):
        vnd = Currency.objects.get(code="VND")
        low = make_job(
            title="Low",
            salary_min=Decimal("10000000"),
            salary_max=Decimal("20000000"),
            currency=vnd,
        )
        high = make_job(
            title="High",
            salary_min=Decimal("30000000"),
            salary_max=Decimal("60000000"),
            currency=vnd,
        )
        none = make_job(title="None")
        self.assertEqual(
            self.search("?ordering=salary_desc"), [str(high.pk), str(low.pk), str(none.pk)]
        )

    def test_salary_desc_uses_min_when_max_missing(self):
        vnd = Currency.objects.get(code="VND")
        ten_to_twenty = make_job(
            title="10-20",
            salary_min=Decimal("10000000"),
            salary_max=Decimal("20000000"),
            currency=vnd,
        )
        from_fifty = make_job(title="From 50", salary_min=Decimal("50000000"), currency=vnd)
        none = make_job(title="None")
        self.assertEqual(
            self.search("?ordering=salary_desc"),
            [str(from_fifty.pk), str(ten_to_twenty.pk), str(none.pk)],
        )

    def test_underscore_only_q_means_no_search(self):
        make_job()
        self.assertEqual(self.search("?q=_"), self.search(""))

    @skipUnless(connection.vendor == "postgresql", "tsvector chỉ có trên PostgreSQL")
    def test_q_matches_dotted_terms_on_postgresql(self):
        node = make_job(title="Node.js Developer")
        vue = make_job(title="Vue.js Frontend")
        asp = make_job(title="ASP.NET Engineer")
        make_job(title="Java Developer")
        self.assertEqual(self.search("?q=node.js"), [str(node.pk)])
        self.assertEqual(self.search("?q=vue.js"), [str(vue.pk)])
        self.assertEqual(self.search("?q=asp.net"), [str(asp.pk)])

    def test_q_with_hyphen_or_space_matches_all_spellings(self):
        joined = make_job(title="Lập trình viên Frontend React")
        hyphen = make_job(title="Front-end Developer")
        spaced = make_job(title="Front End Engineer")
        make_job(title="Backend Developer")
        make_job(title="Lễ tân", description="Trực quầy front desk, cuối tuần")
        expected = {str(joined.pk), str(hyphen.pk), str(spaced.pk)}
        for q in ("front-end", "front%20end", "FRONT-END"):
            with self.subTest(q=q):
                self.assertEqual(set(self.search(f"?q={q}")), expected)

    def test_q_part_of_hyphenated_word_still_matches(self):
        job = make_job(title="Full-stack Developer")
        make_job(title="Backend Developer")
        self.assertEqual(self.search("?q=stack"), [str(job.pk)])
        self.assertEqual(self.search("?q=full%20stack"), [str(job.pk)])

    @skipUnless(connection.vendor == "postgresql", "unaccent chỉ có trên PostgreSQL")
    def test_q_without_accents_matches_accented_text(self):
        general = make_job(title="Kế toán tổng hợp")
        tax = make_job(title="Chuyên viên thuế", requirements="Có chứng chỉ kế toán")
        make_job(title="Kiểm toán viên")
        expected = {str(general.pk), str(tax.pk)}
        for q in ("ke%20toan", "kế%20toán", "KE%20TOAN", "kê%CC%81%20toa%CC%81n"):
            with self.subTest(q=q):
                self.assertEqual(set(self.search(f"?q={q}")), expected)

    @skipUnless(connection.vendor == "postgresql", "unaccent chỉ có trên PostgreSQL")
    def test_q_without_accents_handles_d_stroke(self):
        job = make_job(title="Nhân viên kho", description="Làm việc tại Đà Nẵng")
        make_job(title="Nhân viên kho", description="Làm việc tại Hà Nội")
        self.assertEqual(self.search("?q=da%20nang"), [str(job.pk)])
        self.assertEqual(self.search("?q=%C4%91%C3%A0%20n%E1%BA%B5ng"), [str(job.pk)])

    def test_q_with_typographic_quote_does_not_error(self):
        job = make_job(title="Barista")
        self.assertEqual(self.search("?q=%E2%80%99barista%E2%80%99"), [str(job.pk)])

    @skipUnless(connection.vendor == "postgresql", "bản viết liền chỉ có trong search_vector")
    def test_q_joined_word_matches_hyphenated_title(self):
        joined = make_job(title="Frontend Developer")
        hyphen = make_job(title="Front-end Developer")
        make_job(title="Backend Developer")
        self.assertEqual(set(self.search("?q=frontend")), {str(joined.pk), str(hyphen.pk)})

    def test_default_order_is_newest_and_relevance_without_q_falls_back(self):
        first = make_job(title="A")
        second = make_job(title="B")
        expected = [str(second.pk), str(first.pk)]
        self.assertEqual(self.search(""), expected)
        self.assertEqual(self.search("?ordering=relevance"), expected)

    def test_pagination_with_q(self):
        for i in range(3):
            make_job(title=f"Python {i}")
        data = self.client.get("/api/jobs?q=python&page_size=2").json()
        self.assertEqual(data["count"], 3)
        self.assertEqual(len(data["results"]), 2)
        self.assertIn("q=python", data["next"])


class MyJobsTests(ApiTestCase):
    def test_lists_all_statuses_of_owner_only(self):
        owner = self.as_user()
        mine = [make_job(owner, status=s) for s in JobStatus.values]
        make_job()
        results = self.client.get("/api/jobs/mine").json()["results"]
        self.assertEqual({j["id"] for j in results}, {str(j.pk) for j in mine})

    def test_status_filter(self):
        owner = self.as_user()
        draft = make_job(owner, status=JobStatus.DRAFT)
        make_job(owner)
        body = self.client.get("/api/jobs/mine?status=Draft").json()
        self.assertEqual([j["id"] for j in body["results"]], [str(draft.pk)])
        self.assertEqual(self.client.get("/api/jobs/mine?status=Nope").status_code, 400)

    def test_includes_expired_open_jobs(self):
        owner = self.as_user()
        expired = make_job(owner, deadline=today() - timedelta(days=3))
        results = self.client.get("/api/jobs/mine").json()["results"]
        self.assertEqual([j["id"] for j in results], [str(expired.pk)])

    def test_detail_own_draft_and_others_404(self):
        owner = self.as_user()
        draft = make_job(owner, status=JobStatus.DRAFT)
        other = make_job(status=JobStatus.DRAFT)
        body = self.client.get(f"/api/jobs/mine/{draft.pk}").json()
        self.assertEqual(body["id"], str(draft.pk))
        self.assertIn("description", body)
        self.assertEqual(self.client.get(f"/api/jobs/mine/{other.pk}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/jobs/mine/{uuid.uuid4()}").status_code, 404)


class JobDetailTests(ApiTestCase):
    def test_public_detail_has_everything(self):
        job = make_job(skills=["python"], salary_min=1, currency=Currency.objects.get(code="VND"))
        body = self.client.get(f"/api/jobs/{job.pk}").json()
        self.assertEqual(
            {
                "id",
                "employer_id",
                "title",
                "description",
                "requirements",
                "status",
                "deadline",
                "updated_at",
                "company_name",
                "company_logo_key",
                "skills",
                "province",
            }
            - set(body),
            set(),
        )
        self.assertEqual(body["title"], "Backend Developer")

    def test_closed_and_expired_are_still_visible(self):
        closed = make_job(status=JobStatus.CLOSED)
        expired = make_job(deadline=today() - timedelta(days=2))
        for job in (closed, expired):
            self.assertEqual(self.client.get(f"/api/jobs/{job.pk}").status_code, 200)

    def test_draft_is_404_even_for_owner(self):
        owner = self.as_user()
        draft = make_job(owner, status=JobStatus.DRAFT)
        self.assertEqual(self.client.get(f"/api/jobs/{draft.pk}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/jobs/{uuid.uuid4()}").status_code, 404)

    def test_contract_fields_application_service_needs(self):
        job = make_job(deadline=today() + timedelta(days=1))
        body = self.client.get(f"/api/jobs/{job.pk}").json()
        self.assertEqual(body["id"], str(job.pk))
        self.assertEqual(body["employer_id"], str(job.employer_id))
        self.assertEqual(body["status"], "Open")
        self.assertEqual(body["deadline"], str(job.deadline))


class UpdateJobTests(ApiTestCase):
    def patch(self, job, **data):
        return self.client.patch(f"/api/jobs/{job.pk}", data, format="json")

    def test_edit_content_refreshes_company_copy(self):
        owner = self.as_user()
        job = make_job(owner, company_name="Tên cũ")
        self.fetch_company.return_value = CompanyInfo("Tên mới", "logos/a/b.png")
        response = self.patch(job, title="Senior Backend")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertEqual(body["title"], "Senior Backend")
        self.assertEqual(body["company_name"], "Tên mới")
        self.assertEqual(body["company_logo_key"], "logos/a/b.png")
        self.assertEqual(body["description"], "Phát triển API")  # trường không gửi giữ nguyên
        self.fetch_company.assert_called_once_with(owner)

    def test_status_only_does_not_call_user_service(self):
        owner = self.as_user()
        job = make_job(owner)
        self.fetch_company.side_effect = user_client.UserServiceUnavailable
        response = self.patch(job, status="Closed")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "Closed")
        self.fetch_company.assert_not_called()

    def test_status_transitions(self):
        owner = self.as_user()
        allowed = [("Draft", "Open"), ("Draft", "Pending"), ("Open", "Closed")]
        for old, new in allowed:
            job = make_job(owner, status=old)
            self.assertEqual(self.patch(job, status=new).status_code, 200, (old, new))
        for old, new in [
            ("Draft", "Closed"),
            ("Open", "Draft"),
            ("Closed", "Open"),
            ("Closed", "Draft"),
        ]:
            job = make_job(owner, status=old)
            response = self.patch(job, status=new)
            self.assertEqual(response.status_code, 400, (old, new))
            job.refresh_from_db()
            self.assertEqual(job.status, old)

    def test_same_status_is_not_a_transition(self):
        owner = self.as_user()
        job = make_job(owner)
        self.assertEqual(self.patch(job, status="Open", title="Mới").status_code, 200)

    def test_closed_job_cannot_be_edited(self):
        owner = self.as_user()
        job = make_job(owner, status=JobStatus.CLOSED)
        for data in ({"title": "Mới"}, {"status": "Closed"}, {"status": "Open"}):
            self.assertEqual(self.patch(job, **data).status_code, 400, data)
        self.assertIn("đã đóng", str(self.patch(job, title="Mới").json()))

    def test_not_owner_gets_403_on_public_job_and_404_on_draft(self):
        self.as_user()
        public = make_job()
        draft = make_job(status=JobStatus.DRAFT)
        closed = make_job(status=JobStatus.CLOSED)
        self.assertEqual(self.patch(public, title="X").status_code, 403)
        self.assertEqual(self.patch(closed, title="X").status_code, 403)
        self.assertEqual(self.patch(draft, title="X").status_code, 404)
        self.assertEqual(
            self.client.patch(f"/api/jobs/{uuid.uuid4()}", {}, format="json").status_code, 404
        )
        public.refresh_from_db()
        self.assertEqual(public.title, "Backend Developer")

    def test_validation_uses_merged_values(self):
        owner = self.as_user()
        vnd = Currency.objects.get(code="VND")
        job = make_job(owner, salary_min=10_000_000, salary_max=20_000_000, currency=vnd)
        self.assertIn("salary_max", self.patch(job, salary_max="5000000").json())
        self.assertIn("currency", self.patch(job, currency=None).json())
        self.assertEqual(
            self.patch(job, salary_min=None, salary_max=None, currency=None).status_code, 200
        )
        job.refresh_from_db()
        self.assertIsNone(job.currency)

    def test_deadline_rules(self):
        owner = self.as_user()
        past = today() - timedelta(days=3)
        job = make_job(owner, deadline=past)
        # Sửa tin đang tuyển phải gửi duyệt lại, nên cần hạn còn hiệu lực.
        self.assertIn("deadline", self.patch(job, title="Mới", deadline=str(past)).json())
        other_past = str(today() - timedelta(days=1))
        self.assertIn("deadline", self.patch(job, deadline=other_past).json())
        self.assertEqual(self.patch(job, deadline=None).status_code, 200)

    def test_cannot_open_draft_with_expired_deadline(self):
        owner = self.as_user()
        draft = make_job(owner, status=JobStatus.DRAFT, deadline=today() - timedelta(days=1))
        response = self.patch(draft, status="Open")
        self.assertEqual(response.status_code, 400)
        self.assertIn("deadline", response.json())
        future = str(today() + timedelta(days=7))
        self.assertEqual(self.patch(draft, status="Open", deadline=future).status_code, 200)

    def test_replace_skills(self):
        owner = self.as_user()
        job = make_job(owner, status=JobStatus.DRAFT, skills=["python", "django"])
        java = Skill.objects.get(slug="java").id
        body = self.patch(job, skill_ids=[java]).json()
        self.assertEqual([s["slug"] for s in body["skills"]], ["java"])
        self.assertEqual(self.patch(job, skill_ids=[]).json()["skills"], [])
        self.assertIn("skill_ids", self.patch(job, skill_ids=[999999]).json())

    def test_invalid_values_change_nothing(self):
        owner = self.as_user()
        job = make_job(owner)
        response = self.patch(job, title="Mới", work_model="space")
        self.assertEqual(response.status_code, 400)
        job.refresh_from_db()
        self.assertEqual(job.title, "Backend Developer")

    def test_user_service_problems_on_content_edit(self):
        owner = self.as_user()
        job = make_job(owner)
        self.fetch_company.side_effect = user_client.UserServiceUnavailable
        self.assertEqual(self.patch(job, title="Mới").status_code, 503)
        self.fetch_company.side_effect = None
        self.fetch_company.return_value = None
        self.assertEqual(self.patch(job, title="Mới").status_code, 400)
        job.refresh_from_db()
        self.assertEqual(job.title, "Backend Developer")

    def test_status_and_content_in_one_request(self):
        owner = self.as_user()
        job = make_job(owner, status=JobStatus.DRAFT)
        self.fetch_company.return_value = CompanyInfo("Tên mới", None)
        body = self.patch(job, status="Pending", title="Mới").json()
        self.assertEqual((body["status"], body["title"]), ("Pending", "Mới"))
        self.assertEqual(body["company_name"], "Tên mới")

    def test_concurrent_salary_conflict_returns_400_not_500(self):
        owner = self.as_user()
        vnd = Currency.objects.get(code="VND")
        job = make_job(owner, salary_min=10, salary_max=20, currency=vnd)

        def raise_min_meanwhile(employer_id):
            # PATCH khác (cùng chủ tin) đã nâng salary_min lên 50 trong lúc chờ User Service.
            Job.objects.filter(pk=job.pk).update(salary_min=50, salary_max=60)
            return COMPANY

        with mock.patch("jobs.views.company_info", side_effect=raise_min_meanwhile):
            response = self.patch(job, title="Mới", salary_max=30)
        self.assertEqual(response.status_code, 400)
        self.assertIn("thay đổi", response.json()["detail"])

    def test_empty_patch_changes_nothing(self):
        owner = self.as_user()
        job = make_job(owner)
        self.assertEqual(self.patch(job).status_code, 200)
        self.fetch_company.assert_not_called()

    def test_status_changed_concurrently_is_rejected(self):
        owner = self.as_user()
        job = make_job(owner, status=JobStatus.DRAFT)

        def closed_meanwhile(employer_id):
            # Trong lúc chờ User Service, một request khác đã đóng tin.
            Job.objects.filter(pk=job.pk).update(status=JobStatus.CLOSED)
            return COMPANY

        with mock.patch("jobs.views.company_info", side_effect=closed_meanwhile):
            response = self.patch(job, title="Mới", status="Open")
        self.assertEqual(response.status_code, 400)
        self.assertIn("thay đổi", response.json()["detail"])
        job.refresh_from_db()
        self.assertEqual((job.status, job.title), (JobStatus.CLOSED, "Backend Developer"))


class UserClientTests(TestCase):
    """fetch_company gọi HTTP thật tới User Service; ở đây giả lập urlopen."""

    def response(self, body):
        import io
        import json

        return mock.MagicMock(
            __enter__=lambda s: io.BytesIO(json.dumps(body).encode()), __exit__=lambda *a: False
        )

    # Cố định URL: .env local (chép từ .env.example) đặt USER_SERVICE_URL=http://localhost:8001.
    @override_settings(USER_SERVICE_URL="http://user-service:8000")
    @mock.patch("jobs.user_client.urlopen")
    def test_ok_and_url(self, urlopen):
        urlopen.return_value = self.response({"company_name": "ABC", "logo_key": None})
        sub = uuid.uuid4()
        company = user_client.fetch_company(sub)
        self.assertEqual(company, CompanyInfo("ABC", None))
        url = urlopen.call_args.args[0]
        self.assertEqual(url, f"http://user-service:8000/api/users/{sub}/company-profile")
        self.assertEqual(urlopen.call_args.kwargs["timeout"], 3.0)

    @mock.patch("jobs.user_client.urlopen")
    def test_404_means_no_profile(self, urlopen):
        import io
        from urllib.error import HTTPError

        urlopen.side_effect = HTTPError("u", 404, "nf", {}, io.BytesIO(b'{"detail": "Not found."}'))
        self.assertIsNone(user_client.fetch_company(uuid.uuid4()))

    @mock.patch("jobs.user_client.urlopen")
    def test_infrastructure_404_is_not_missing_profile(self, urlopen):
        import io
        from urllib.error import HTTPError

        for body in (b"<html>Not Found</html>", b"", b"[]"):
            urlopen.side_effect = HTTPError("u", 404, "nf", {}, io.BytesIO(body))
            with self.assertRaises(user_client.UserServiceUnavailable, msg=body):
                user_client.fetch_company(uuid.uuid4())
        urlopen.side_effect = HTTPError("u", 404, "nf", {}, io.BytesIO(b'{"detail": "x"}'))
        self.assertIsNone(user_client.fetch_company(uuid.uuid4()))

    @mock.patch("jobs.user_client.urlopen")
    def test_errors_become_unavailable(self, urlopen):
        import http.client
        from urllib.error import HTTPError, URLError

        errors = [
            HTTPError("u", 500, "err", {}, None),
            HTTPError("u", 403, "forbidden", {}, None),
            URLError("down"),
            TimeoutError(),
            http.client.IncompleteRead(b""),
            ValueError("bad json"),
        ]
        for error in errors:
            urlopen.side_effect = error
            with self.assertRaises(user_client.UserServiceUnavailable, msg=repr(error)):
                user_client.fetch_company(uuid.uuid4())

    @mock.patch("jobs.user_client.urlopen")
    def test_bad_payload_becomes_unavailable(self, urlopen):
        for body in (
            [],
            {},
            {"company_name": ""},
            {"company_name": 5},
            {"company_name": "A", "logo_key": 3},
        ):
            urlopen.return_value = self.response(body)
            with self.assertRaises(user_client.UserServiceUnavailable, msg=repr(body)):
                user_client.fetch_company(uuid.uuid4())


class MoneyPrecisionTests(ApiTestCase):
    def test_money_is_string_with_two_decimals(self):
        job = make_job(
            salary_min=Decimal("15000000"),
            salary_max=Decimal("25000000.5"),
            currency=Currency.objects.get(code="VND"),
        )
        body = self.client.get(f"/api/jobs/{job.pk}").json()
        self.assertEqual(body["salary_min"], "15000000.00")
        self.assertEqual(body["salary_max"], "25000000.50")


TOKEN = "test-internal-token"
OPEN_JOBS_URL = "/api/jobs/internal/open-with-skills"


@override_settings(INTERNAL_API_TOKEN=TOKEN)
class InternalOpenJobsTests(ApiTestCase):
    def internal_get(self, params="", token=TOKEN):
        self.client.credentials()
        headers = {} if token is None else {"HTTP_X_INTERNAL_TOKEN": token}
        return self.client.get(OPEN_JOBS_URL + params, **headers)

    def test_missing_or_wrong_token_is_forbidden(self):
        make_job()
        self.assertEqual(self.internal_get(token=None).status_code, 403)
        self.assertEqual(self.internal_get(token="sai").status_code, 403)
        self.assertEqual(self.internal_get(token="").status_code, 403)

    def test_unconfigured_token_is_forbidden(self):
        with override_settings(INTERNAL_API_TOKEN=""):
            self.assertEqual(self.internal_get(token="").status_code, 403)
            self.assertEqual(self.internal_get(token=TOKEN).status_code, 403)

    def test_user_headers_do_not_replace_token(self):
        self.client.credentials(HTTP_X_USER_SUB=str(uuid.uuid4()), HTTP_X_USER_GROUPS="employer")
        self.assertEqual(self.client.get(OPEN_JOBS_URL).status_code, 403)

    def test_returns_open_jobs_with_sorted_skill_ids(self):
        job = make_job(skills=["python", "django"])
        body = self.internal_get().json()
        self.assertEqual(len(body), 1)
        item = body[0]
        self.assertEqual(item["id"], str(job.pk))
        self.assertEqual(item["title"], "Backend Developer")
        self.assertEqual(item["employer_id"], str(job.employer_id))
        self.assertEqual(item["province"]["code"], "01")
        self.assertIn("name", item["province"])
        self.assertEqual(item["company_name"], job.company_name)
        for field in ("work_model", "employment_type", "currency", "deadline", "company_logo_key"):
            self.assertIn(field, item)
        self.assertEqual({s["name"] for s in item["skills"]}, {"Python", "Django"})
        expected = sorted(
            Skill.objects.filter(slug__in=["python", "django"]).values_list("id", flat=True)
        )
        self.assertEqual(item["skill_ids"], expected)
        self.assertNotIn("description", item)

    def test_job_without_skills_has_empty_list(self):
        make_job()
        self.assertEqual(self.internal_get().json()[0]["skill_ids"], [])

    def test_no_open_jobs_returns_empty_list(self):
        make_job(status=JobStatus.DRAFT)
        make_job(status=JobStatus.CLOSED)
        response = self.internal_get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_excludes_draft_closed_and_expired(self):
        make_job(title="Còn hạn", deadline=today() + timedelta(days=1))
        make_job(title="Hết hạn", deadline=today() - timedelta(days=1))
        make_job(title="Nháp", status=JobStatus.DRAFT)
        make_job(title="Đã đóng", status=JobStatus.CLOSED)
        make_job(title="Hạn hôm nay", deadline=today())
        titles = {item["title"] for item in self.internal_get().json()}
        self.assertEqual(titles, {"Còn hạn", "Hạn hôm nay"})

    def test_newest_first_and_limit(self):
        stagger(*[make_job(title=f"Tin {index}") for index in range(3)])
        titles = [item["title"] for item in self.internal_get().json()]
        self.assertEqual(titles, ["Tin 2", "Tin 1", "Tin 0"])
        limited = self.internal_get("?limit=2").json()
        self.assertEqual([item["title"] for item in limited], ["Tin 2", "Tin 1"])

    def test_invalid_limit_is_rejected(self):
        for value in ("0", "501", "abc"):
            self.assertEqual(self.internal_get(f"?limit={value}").status_code, 400, value)

    def test_query_count_does_not_grow_with_jobs(self):
        for _ in range(5):
            make_job(skills=["python", "django"])
        with self.assertNumQueries(2):
            self.internal_get()
