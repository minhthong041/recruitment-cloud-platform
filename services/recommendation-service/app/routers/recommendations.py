"""GET /api/recommendations: gợi ý việc làm cho ứng viên.

Theo docs/openapi/recommendation-service.yaml; công thức ở app/recommender.py và
docs/db/recommendation-db.md. Thứ tự chiến lược: `history` (có hành vi khớp tin đang mở) →
`profile` (kỹ năng trong hồ sơ khớp tin) → `latest`. Luôn bỏ tin ứng viên đã `APPLY`.
"""

import asyncio
import logging
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app import recommender
from app.auth import CANDIDATE, CurrentUser, require_group
from app.clients import ServiceClients, get_service_clients
from app.dynamodb import get_events_table
from app.recommender import Event, RecommendedJob

logger = logging.getLogger(__name__)
router = APIRouter(tags=["recommendations"])

HISTORY_SIZE = 50  # số hành vi gần nhất dùng để tính sở thích (docs/db/recommendation-db.md)

CandidateDep = Annotated[CurrentUser, Depends(require_group(CANDIDATE))]
ClientsDep = Annotated[ServiceClients, Depends(get_service_clients)]
TableDep = Annotated[object, Depends(get_events_table)]


class Strategy(StrEnum):
    HISTORY = "history"
    PROFILE = "profile"
    LATEST = "latest"


class Recommendation(BaseModel):
    job: RecommendedJob
    score: float
    reasons: list[str]


class RecommendationList(BaseModel):
    strategy: Strategy
    items: list[Recommendation]


async def _dynamodb(func, **kwargs):
    try:
        return await asyncio.to_thread(func, **kwargs)
    except (ClientError, BotoCoreError) as exc:
        # Không đọc được hành vi thì không biết tin nào đã nộp để loại ra: 503 thay vì gợi ý sai.
        logger.error("Đọc DynamoDB lỗi: %r", exc)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Không đọc được lịch sử hành vi, thử lại sau."
        ) from exc


def _parse_event(item: dict) -> Event | None:
    try:
        created_at = datetime.fromisoformat(item["created_at"])
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)
        return Event(
            job_id=item["job_id"],
            event_type=item["event_type"],
            created_at=created_at,
            skills=frozenset(item.get("skills") or ()),
            province_code=item.get("province_code"),
            work_model=item.get("work_model"),
        )
    except (KeyError, TypeError, ValueError):
        logger.warning("Bỏ qua sự kiện sai định dạng: %s", item.get("sk"))
        return None


async def _recent_events(table, user_id: str) -> list[Event]:
    result = await _dynamodb(
        table.query,
        KeyConditionExpression=Key("user_id").eq(user_id),
        ScanIndexForward=False,
        Limit=HISTORY_SIZE,
    )
    events = (_parse_event(item) for item in result.get("Items", []))
    return [event for event in events if event is not None]


async def _applied_job_ids(table, user_id: str) -> set[str]:
    """Mọi tin đã APPLY (không chỉ trong 50 hành vi gần nhất); đọc hết các trang của Query."""
    query = {
        "KeyConditionExpression": Key("user_id").eq(user_id),
        "FilterExpression": Attr("event_type").eq("APPLY"),
        "ProjectionExpression": "job_id",
    }
    applied: set[str] = set()
    while True:
        result = await _dynamodb(table.query, **query)
        applied.update(item["job_id"] for item in result.get("Items", []) if "job_id" in item)
        if not result.get("LastEvaluatedKey"):
            return applied
        query["ExclusiveStartKey"] = result["LastEvaluatedKey"]


def _response(strategy: Strategy, scored: list[recommender.Scored]) -> RecommendationList:
    items = [
        Recommendation(
            job=RecommendedJob.model_validate(entry.job.model_dump()),
            score=entry.score,
            reasons=entry.reasons,
        )
        for entry in scored
    ]
    return RecommendationList(strategy=strategy, items=items)


@router.get("", response_model=RecommendationList)
async def list_recommendations(
    user: CandidateDep,
    clients: ClientsDep,
    table: TableDep,
    limit: Annotated[int, Query(ge=1, le=20)] = 10,
) -> RecommendationList:
    user_id = str(user.sub)
    jobs, events, applied = await asyncio.gather(
        clients.list_open_jobs(),
        _recent_events(table, user_id),
        _applied_job_ids(table, user_id),
    )
    candidates = [job for job in jobs if str(job.id) not in applied]

    preferences = recommender.build_preferences(events, datetime.now(UTC))
    if not preferences.is_empty():
        scored = recommender.rank(
            (recommender.score_history(job, preferences) for job in candidates), limit
        )
        if scored:
            return _response(Strategy.HISTORY, scored)

    skill_ids = await clients.get_candidate_skill_ids(user.sub)
    if skill_ids:
        scored = recommender.rank(
            (recommender.score_profile(job, skill_ids) for job in candidates), limit
        )
        if scored:
            return _response(Strategy.PROFILE, scored)

    return _response(Strategy.LATEST, recommender.latest(candidates, limit))
