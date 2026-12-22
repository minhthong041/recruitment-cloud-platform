"""API nội bộ: chỉ gọi qua ECS Service Connect; từ Internet thì ALB trả 404.

Người gọi gửi header X-Internal-Token khớp INTERNAL_API_TOKEN (giống /api/users/internal/*).
"""

import hmac
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.models import Application

router = APIRouter(prefix="/internal", tags=["internal"])


async def require_internal_token(
    x_internal_token: Annotated[str | None, Header()] = None,
) -> None:
    # Chưa cấu hình token thì từ chối mọi request (không mở API nội bộ do quên cấu hình).
    expected = settings.internal_api_token
    given = x_internal_token or ""
    if not expected or not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Thiếu hoặc sai header X-Internal-Token.")


class CandidateAccess(BaseModel):
    has_applied: bool


@router.get(
    "/employers/{employer_id}/candidates/{candidate_id}",
    response_model=CandidateAccess,
    dependencies=[Depends(require_internal_token)],
)
async def get_candidate_access(
    employer_id: uuid.UUID,
    candidate_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
):
    """Ứng viên đã từng nộp hồ sơ (mọi trạng thái) vào một tin của nhà tuyển dụng này chưa.

    User Service dùng để quyết định nhà tuyển dụng có được xem hồ sơ ứng viên hay không.
    """
    query = select(
        exists().where(
            Application.employer_id == employer_id, Application.candidate_id == candidate_id
        )
    )
    return CandidateAccess(has_applied=bool(await session.scalar(query)))
