"""Công thức chấm điểm trong app/recommender.py (hàm thuần)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app import recommender
from app.recommender import Event, OpenJob

NOW = datetime(2026, 12, 11, 8, 0, tzinfo=UTC)
SKILLS = {
    "python": (1, "Python"),
    "django": (2, "Django"),
    "react": (3, "React"),
    "java": (4, "Java"),
    "sql": (5, "SQL"),
    "go": (6, "Go"),
    "docker": (7, "Docker"),
    "aws": (8, "AWS"),
    "linux": (9, "Linux"),
    "git": (10, "Git"),
    "redis": (11, "Redis"),
}


def make_job(skills=("python",), province=("79", "Hồ Chí Minh"), work_model="hybrid", **extra):
    return OpenJob.model_validate(
        {
            "id": str(uuid.uuid4()),
            "title": "Backend Developer",
            "company_name": "Công ty ABC",
            "province": {"code": province[0], "name": province[1]},
            "work_model": work_model,
            "employment_type": "FullTime",
            "skills": [{"id": SKILLS[s][0], "name": SKILLS[s][1], "slug": s} for s in skills],
            "skill_ids": sorted(SKILLS[s][0] for s in skills),
            **extra,
        }
    )


def event(event_type="VIEW", skills=("python",), province="79", work_model="hybrid", days=0):
    return Event(
        job_id=str(uuid.uuid4()),
        event_type=event_type,
        created_at=NOW - timedelta(days=days),
        skills=frozenset(skills),
        province_code=province,
        work_model=work_model,
    )


def test_event_weight_by_type_and_half_life():
    assert recommender.event_weight(event("APPLY"), NOW) == pytest.approx(3)
    assert recommender.event_weight(event("CLICK"), NOW) == pytest.approx(2)
    assert recommender.event_weight(event("VIEW"), NOW) == pytest.approx(1)
    assert recommender.event_weight(event("APPLY", days=14), NOW) == pytest.approx(1.5)
    assert recommender.event_weight(event("VIEW", days=28), NOW) == pytest.approx(0.25)


def test_event_weight_unknown_type_or_future_time():
    assert recommender.event_weight(event("SHARE"), NOW) == 0
    # đồng hồ lệch: sự kiện "ở tương lai" không được tăng trọng số
    assert recommender.event_weight(event("VIEW", days=-1), NOW) == pytest.approx(1)


def test_preferences_are_normalized_to_max_one():
    prefs = recommender.build_preferences(
        [
            event("APPLY", skills=("python", "django"), province="79"),
            event("VIEW", skills=("python",), province="01", work_model="remote"),
        ],
        NOW,
    )

    assert prefs.skills == pytest.approx({"python": 1.0, "django": 0.75})
    assert prefs.provinces == pytest.approx({"79": 1.0, "01": 1 / 3})
    assert prefs.work_models == pytest.approx({"hybrid": 1.0, "remote": 1 / 3})


def test_preferences_from_no_events_are_empty():
    assert recommender.build_preferences([], NOW).is_empty()


def test_weighted_jaccard():
    prefs = {"python": 1.0, "django": 0.5}

    assert recommender.weighted_jaccard(prefs, {"python", "django"}) == pytest.approx(1.5 / 2)
    assert recommender.weighted_jaccard(prefs, {"python"}) == pytest.approx(1 / 1.5)
    # thêm kỹ năng không liên quan làm giảm điểm
    assert recommender.weighted_jaccard(prefs, {"python", "java", "sql"}) == pytest.approx(1 / 3.5)
    assert recommender.weighted_jaccard(prefs, {"react"}) == 0
    assert recommender.weighted_jaccard(prefs, set()) == 0


def test_history_score_combines_skill_province_and_work_model():
    prefs = recommender.build_preferences([event("APPLY", skills=("python", "django"))], NOW)

    full = recommender.score_history(make_job(skills=("python", "django")), prefs)
    other_province = recommender.score_history(
        make_job(skills=("python", "django"), province=("01", "Hà Nội")), prefs
    )

    assert full.score == pytest.approx(10.0)
    assert full.reasons == [
        "Khớp kỹ năng bạn quan tâm: Python, Django",
        "Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh",
        "Hình thức làm việc bạn hay chọn: Kết hợp",
    ]
    assert other_province.score == pytest.approx(8.0)
    assert len(other_province.reasons) == 2


def test_history_province_only_match_is_kept_work_model_only_is_not():
    prefs = recommender.build_preferences([event("CLICK", skills=("python",))], NOW)

    province_only = recommender.score_history(make_job(skills=("java",)), prefs)
    work_model_only = recommender.score_history(
        make_job(skills=("java",), province=("01", "Hà Nội")), prefs
    )

    assert province_only.score == pytest.approx(3.0)
    assert province_only.reasons[0] == "Cùng tỉnh/thành bạn hay xem: Hồ Chí Minh"
    assert work_model_only is None


def test_history_skill_match_ranks_above_province_only_match():
    # 5 lượt VIEW các tin Python khác nhau ở HCM, hybrid: điểm kỹ năng bị chia nhỏ nên tin
    # khác ngành cùng tỉnh, cùng hình thức (3,0) từng có điểm cao hơn tin đúng kỹ năng ở tỉnh khác.
    viewed = [
        ("python", "django", "sql"),
        ("python", "react", "java"),
        ("python", "go", "docker"),
        ("python", "aws", "linux"),
        ("python", "git", "redis"),
    ]
    prefs = recommender.build_preferences([event(skills=s) for s in viewed], NOW)
    hanoi = ("01", "Hà Nội")
    python_hcm = make_job(skills=("python", "django"))
    accounting_hcm = make_job(skills=())
    python_hanoi = make_job(skills=("python",), province=hanoi, work_model="remote")
    python_sql_hanoi = make_job(
        skills=("python", "django", "sql"), province=hanoi, work_model="remote"
    )

    scored = [
        recommender.score_history(job, prefs)
        for job in (accounting_hcm, python_hanoi, python_sql_hanoi, python_hcm)
    ]
    ranked = recommender.rank(scored, limit=10)

    assert scored[0].score > scored[1].score  # tình huống C nêu ở review PR #50
    assert [item.job for item in ranked] == [
        python_hcm,
        python_hanoi,
        python_sql_hanoi,
        accounting_hcm,
    ]


def test_history_reason_lists_most_preferred_skills_first():
    prefs = recommender.build_preferences(
        [event("APPLY", skills=("sql",)), event("VIEW", skills=("python", "java", "sql"))], NOW
    )
    job = make_job(skills=("python", "java", "sql", "react"))

    assert (
        recommender.score_history(job, prefs)
        .reasons[0]
        .startswith("Khớp kỹ năng bạn quan tâm: SQL, ")
    )


def test_profile_score_is_jaccard_of_skill_ids():
    scored = recommender.score_profile(make_job(skills=("python", "react")), {1, 2})

    assert scored.score == pytest.approx(10 / 3, abs=0.01)
    assert scored.reasons == ["Khớp kỹ năng trong hồ sơ: Python"]
    assert recommender.score_profile(make_job(skills=("java",)), {1, 2}) is None
    assert recommender.score_profile(make_job(skills=()), {1}) is None


def test_rank_drops_none_sorts_by_score_and_keeps_order_on_ties():
    first, second, third = make_job(), make_job(), make_job()
    scored = [
        recommender.Scored(first, 1.0, []),
        None,
        recommender.Scored(second, 5.0, []),
        recommender.Scored(third, 1.0, []),
    ]

    ranked = recommender.rank(scored, limit=10)

    assert [item.job for item in ranked] == [second, first, third]
    assert len(recommender.rank(scored, limit=2)) == 2


def test_latest_keeps_order_and_limit():
    jobs = [make_job() for _ in range(3)]

    result = recommender.latest(jobs, limit=2)

    assert [item.job for item in result] == jobs[:2]
    assert all(item.score == 0 and item.reasons == ["Tin mới đăng"] for item in result)
