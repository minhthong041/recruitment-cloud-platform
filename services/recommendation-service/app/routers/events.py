"""POST /api/recommendations/events: ghi hành vi VIEW / CLICK / APPLY của ứng viên.

Theo docs/openapi/recommendation-service.yaml và docs/db/recommendation-db.md. Frontend gọi kiểu
"fire-and-forget". Bản sao `skills`, `province_code`, `work_model` lấy từ Job Service, không nhận
từ client. `VIEW` cùng tin trong 5 phút gần nhất thì không ghi lại (`recorded = false`); chống trùng
kiểu best effort (đọc rồi mới ghi), hai request đồng thời vẫn có thể cùng ghi.
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.auth import CANDIDATE, CurrentUser, require_group
from app.clients import ServiceClients, get_service_clients
from app.dynamodb import get_events_table

logger = logging.getLogger(__name__)
router = APIRouter(tags=["events"])

TTL_DAYS = 180
VIEW_DEDUP_WINDOW = timedelta(minutes=5)

CandidateDep = Annotated[CurrentUser, Depends(require_group(CANDIDATE))]
ClientsDep = Annotated[ServiceClients, Depends(get_service_clients)]
TableDep = Annotated[object, Depends(get_events_table)]


class EventType(StrEnum):
    VIEW = "VIEW"
    CLICK = "CLICK"
    APPLY = "APPLY"


class EventSource(StrEnum):
    SEARCH = "search"
    RECOMMENDATION = "recommendation"
    JOB_DETAIL = "job_detail"


class EventCreate(BaseModel):
    job_id: uuid.UUID
    event_type: EventType
    source: EventSource | None = None


class EventAccepted(BaseModel):
    recorded: bool
    event_id: uuid.UUID | None


def _iso_ms(moment: datetime) -> str:
    """Dạng `2026-11-19T08:30:00.123Z`: có mili giây để sort key sắp đúng thứ tự."""
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def _dynamodb(func, **kwargs):
    try:
        return await asyncio.to_thread(func, **kwargs)
    except (ClientError, BotoCoreError) as exc:
        logger.error("Gọi DynamoDB lỗi: %r", exc)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Không ghi được hành vi, thử lại sau."
        ) from exc


async def _viewed_recently(table, user_id: str, job_id: str, now: datetime) -> bool:
    query = {
        "KeyConditionExpression": Key("user_id").eq(user_id)
        & Key("sk").gte(_iso_ms(now - VIEW_DEDUP_WINDOW)),
        "FilterExpression": Attr("event_type").eq(EventType.VIEW.value) & Attr("job_id").eq(job_id),
        "ProjectionExpression": "sk",
    }
    while True:
        result = await _dynamodb(table.query, **query)
        if result.get("Items"):
            return True
        if not result.get("LastEvaluatedKey"):
            return False
        query["ExclusiveStartKey"] = result["LastEvaluatedKey"]


@router.post("/events", status_code=status.HTTP_202_ACCEPTED, response_model=EventAccepted)
async def record_event(
    body: EventCreate, user: CandidateDep, clients: ClientsDep, table: TableDep
) -> EventAccepted:
    job = await clients.get_job(body.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy tin tuyển dụng.")

    user_id = str(user.sub)
    job_id = str(job.id)
    now = datetime.now(UTC)
    if body.event_type == EventType.VIEW and await _viewed_recently(table, user_id, job_id, now):
        return EventAccepted(recorded=False, event_id=None)

    event_id = uuid.uuid4()
    item = {
        "user_id": user_id,
        "sk": f"{_iso_ms(now)}#{event_id}",
        "event_id": str(event_id),
        "event_type": body.event_type.value,
        "job_id": job_id,
        "created_at": _iso_ms(now),
        "expires_at": int((now + timedelta(days=TTL_DAYS)).timestamp()),
    }
    # DynamoDB không cho lưu String Set rỗng hay chuỗi rỗng ở thuộc tính không phải key: bỏ qua.
    if job.skills:
        item["skills"] = set(job.skills)
    if job.province_code:
        item["province_code"] = job.province_code
    if job.work_model:
        item["work_model"] = job.work_model
    if body.source is not None:
        item["source"] = body.source.value

    await _dynamodb(table.put_item, Item=item)
    return EventAccepted(recorded=True, event_id=event_id)
