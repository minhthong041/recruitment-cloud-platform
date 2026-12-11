"""Công thức chấm điểm gợi ý: hàm thuần, không gọi mạng hay DynamoDB (dễ test).

Chi tiết và lý do chọn: docs/db/recommendation-db.md mục "Thuật toán gợi ý". Tóm tắt:

- `history`: mỗi hành vi có trọng số `APPLY` = 3, `CLICK` = 2, `VIEW` = 1, nhân hệ số giảm
  một nửa sau mỗi 14 ngày. Cộng trọng số theo kỹ năng, tỉnh, hình thức làm việc của tin trong
  hành vi, chia cho giá trị lớn nhất để về [0, 1]. Độ khớp kỹ năng là **Jaccard có trọng số**
  giữa sở thích đó và tập kỹ năng của tin;
  điểm = 10 × (0,7 × kỹ năng + 0,2 × tỉnh + 0,1 × hình thức).
  Tin chỉ khớp hình thức làm việc thì không gợi ý; tin không trùng kỹ năng nào (chỉ khớp tỉnh)
  luôn xếp sau các tin có trùng kỹ năng.
- `profile`: điểm = 10 × Jaccard giữa `skill_id` trong hồ sơ ứng viên và `skill_ids` của tin.
- `latest`: tin mới nhất, điểm 0.

Điểm bằng nhau thì giữ thứ tự Job Service trả về (mới nhất trước).
"""

import math
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime

from pydantic import BaseModel

TYPE_WEIGHTS = {"APPLY": 3.0, "CLICK": 2.0, "VIEW": 1.0}
HALF_LIFE_DAYS = 14.0
SKILL_WEIGHT = 0.7
PROVINCE_WEIGHT = 0.2
WORK_MODEL_WEIGHT = 0.1
SCORE_SCALE = 10.0
MAX_REASON_SKILLS = 3

WORK_MODEL_LABELS = {"onsite": "Tại văn phòng", "remote": "Từ xa", "hybrid": "Kết hợp"}
LATEST_REASON = "Tin mới đăng"


class Province(BaseModel):
    code: str
    name: str


class Skill(BaseModel):
    id: int
    name: str
    slug: str


class RecommendedJob(BaseModel):
    """Các trường của `JobSummary` (Job Service) đủ để hiển thị thẻ job."""

    id: uuid.UUID
    title: str
    company_name: str
    company_logo_key: str | None = None
    province: Province
    work_model: str
    employment_type: str
    salary_min: str | None = None  # chuỗi thập phân, giữ nguyên như Job Service trả
    salary_max: str | None = None
    currency: str | None = None
    deadline: date | None = None
    skills: list[Skill]


class OpenJob(RecommendedJob):
    """Một phần tử của `GET /api/jobs/internal/open-with-skills`."""

    skill_ids: list[int]


@dataclass(frozen=True)
class Event:
    """Một hành vi đọc từ bảng `recommendation-events` (các bản sao của tin có thể trống)."""

    job_id: str
    event_type: str
    created_at: datetime
    skills: frozenset[str] = frozenset()
    province_code: str | None = None
    work_model: str | None = None


@dataclass(frozen=True)
class Preferences:
    """Mức quan tâm đã chuẩn hóa về (0, 1] theo từng chiều."""

    skills: dict[str, float]
    provinces: dict[str, float]
    work_models: dict[str, float]

    def is_empty(self) -> bool:
        return not (self.skills or self.provinces or self.work_models)


@dataclass(frozen=True)
class Scored:
    job: OpenJob
    score: float
    reasons: list[str]
    skill_match: bool = True  # False: chỉ trùng tỉnh (history), luôn xếp sau tin có trùng kỹ năng


def event_weight(event: Event, now: datetime) -> float:
    age_days = max((now - event.created_at).total_seconds() / 86400, 0.0)
    return TYPE_WEIGHTS.get(event.event_type, 0.0) * math.pow(0.5, age_days / HALF_LIFE_DAYS)


def _normalize(totals: dict[str, float]) -> dict[str, float]:
    top = max(totals.values(), default=0.0)
    if top <= 0:
        return {}
    return {key: value / top for key, value in totals.items() if value > 0}


def build_preferences(events: Iterable[Event], now: datetime) -> Preferences:
    skills: dict[str, float] = {}
    provinces: dict[str, float] = {}
    work_models: dict[str, float] = {}
    for event in events:
        weight = event_weight(event, now)
        for slug in event.skills:
            skills[slug] = skills.get(slug, 0.0) + weight
        if event.province_code:
            provinces[event.province_code] = provinces.get(event.province_code, 0.0) + weight
        if event.work_model:
            work_models[event.work_model] = work_models.get(event.work_model, 0.0) + weight
    return Preferences(_normalize(skills), _normalize(provinces), _normalize(work_models))


def weighted_jaccard(preferences: dict[str, float], job_keys: set[str]) -> float:
    """Jaccard có trọng số: tin có kỹ năng k thì trọng số 1, không có thì 0.

    sum(min) / sum(max) = (tổng sở thích của kỹ năng tin có) / (số kỹ năng của tin + tổng sở thích
    của kỹ năng tin không có). Tin càng có nhiều kỹ năng không liên quan thì điểm càng giảm.
    """
    if not job_keys:
        return 0.0
    matched = sum(preferences.get(key, 0.0) for key in job_keys)
    unmatched = sum(value for key, value in preferences.items() if key not in job_keys)
    return matched / (len(job_keys) + unmatched)


def jaccard(left: set, right: set) -> float:
    union = left | right
    return len(left & right) / len(union) if union else 0.0


def _skill_names(job: OpenJob, keep, order_key) -> str:
    chosen = sorted((skill for skill in job.skills if keep(skill)), key=order_key)
    return ", ".join(skill.name for skill in chosen[:MAX_REASON_SKILLS])


def score_history(job: OpenJob, preferences: Preferences) -> Scored | None:
    slugs = {skill.slug for skill in job.skills}
    skill_score = weighted_jaccard(preferences.skills, slugs)
    province_score = preferences.provinces.get(job.province.code, 0.0)
    work_model_score = preferences.work_models.get(job.work_model, 0.0)
    if skill_score <= 0 and province_score <= 0:
        return None  # chỉ trùng hình thức làm việc (3 giá trị) thì quá chung chung để gợi ý

    score = SCORE_SCALE * (
        SKILL_WEIGHT * skill_score
        + PROVINCE_WEIGHT * province_score
        + WORK_MODEL_WEIGHT * work_model_score
    )
    reasons = []
    if skill_score > 0:
        names = _skill_names(
            job,
            keep=lambda s: s.slug in preferences.skills,
            order_key=lambda s: -preferences.skills[s.slug],
        )
        reasons.append(f"Khớp kỹ năng bạn quan tâm: {names}")
    if province_score > 0:
        reasons.append(f"Cùng tỉnh/thành bạn hay xem: {job.province.name}")
    if work_model_score > 0:
        label = WORK_MODEL_LABELS.get(job.work_model, job.work_model)
        reasons.append(f"Hình thức làm việc bạn hay chọn: {label}")
    return Scored(job, round(score, 2), reasons, skill_match=skill_score > 0)


def score_profile(job: OpenJob, skill_ids: set[int]) -> Scored | None:
    similarity = jaccard(skill_ids, set(job.skill_ids))
    if similarity <= 0:
        return None
    names = _skill_names(job, keep=lambda s: s.id in skill_ids, order_key=lambda s: s.name)
    return Scored(job, round(SCORE_SCALE * similarity, 2), [f"Khớp kỹ năng trong hồ sơ: {names}"])


def rank(scored: Iterable[Scored | None], limit: int) -> list[Scored]:
    """Bỏ tin không khớp; tin trùng kỹ năng trước, tin chỉ trùng tỉnh sau; mỗi nhóm điểm giảm dần.

    Nếu chỉ xếp theo điểm, ứng viên xem nhiều tin có kỹ năng khác nhau sẽ có điểm kỹ năng thấp,
    nên tin khác ngành cùng tỉnh, cùng hình thức (tối đa 3,0) có thể đứng trên tin đúng kỹ năng.
    `sorted` ổn định nên điểm bằng nhau giữ thứ tự mới nhất trước.
    """
    kept = [item for item in scored if item is not None]
    return sorted(kept, key=lambda item: (not item.skill_match, -item.score))[:limit]


def latest(jobs: Iterable[OpenJob], limit: int) -> list[Scored]:
    result = []
    for job in jobs:
        if len(result) >= limit:
            break
        result.append(Scored(job, 0.0, [LATEST_REASON]))
    return result
