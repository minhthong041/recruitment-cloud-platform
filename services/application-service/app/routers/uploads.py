"""POST /api/applications/uploads: cấp Pre-signed POST để client upload CV, avatar, logo lên S3.

Quy tắc theo docs/openapi/application-service.yaml (operation createUpload).
"""

import asyncio
import uuid
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.auth import CANDIDATE, EMPLOYER, CurrentUserDep, ensure_group
from app.config import settings
from app.storage import get_s3_client

router = APIRouter(tags=["uploads"])

MB = 1024 * 1024
EXPIRES_IN = 300  # giây
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
EXTENSIONS = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}


@dataclass(frozen=True)
class UploadRule:
    group: str
    content_types: frozenset[str]
    max_size_bytes: int
    prefix: str
    public: bool  # True: bucket ảnh, xem qua CloudFront; False: bucket CV private


RULES = {
    "cv": UploadRule(CANDIDATE, frozenset({"application/pdf"}), 5 * MB, "cv", public=False),
    "avatar": UploadRule(CANDIDATE, IMAGE_TYPES, 2 * MB, "avatars", public=True),
    "logo": UploadRule(EMPLOYER, IMAGE_TYPES, 2 * MB, "logos", public=True),
}


class UploadRequest(BaseModel):
    purpose: Literal["cv", "avatar", "logo"]
    content_type: Literal["application/pdf", "image/jpeg", "image/png", "image/webp"]


class UploadTicket(BaseModel):
    key: str
    url: str
    fields: dict[str, str]
    max_size_bytes: int
    expires_in: int
    public_url: str | None


@router.post("/uploads", status_code=status.HTTP_201_CREATED, response_model=UploadTicket)
async def create_upload(
    body: UploadRequest, user: CurrentUserDep, s3: Annotated[object, Depends(get_s3_client)]
):
    rule = RULES[body.purpose]
    ensure_group(user, rule.group)

    if body.content_type not in rule.content_types:
        allowed = ", ".join(sorted(rule.content_types))
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"content_type": [f"Với purpose '{body.purpose}' chỉ nhận: {allowed}."]},
        )

    bucket = settings.media_bucket_name if rule.public else settings.cv_bucket_name
    if not bucket:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Chưa cấu hình bucket lưu file.")

    # Server tự sinh key (không dùng tên file người dùng); tiền tố <sub>/ để API khác kiểm tra
    # đúng chủ file.
    key = f"{rule.prefix}/{user.sub}/{uuid.uuid4()}.{EXTENSIONS[body.content_type]}"
    # Ký URL không gọi mạng, nhưng lần đầu boto3 có thể lấy credentials từ ECS metadata:
    # chạy ngoài event loop.
    presigned = await asyncio.to_thread(
        s3.generate_presigned_post,
        Bucket=bucket,
        Key=key,
        Fields={"Content-Type": body.content_type},
        Conditions=[
            {"Content-Type": body.content_type},
            ["content-length-range", 1, rule.max_size_bytes],
        ],
        ExpiresIn=EXPIRES_IN,
    )

    public_url = None
    if rule.public and settings.media_base_url:
        public_url = f"{settings.media_base_url.rstrip('/')}/{key}"

    return UploadTicket(
        key=key,
        url=presigned["url"],
        fields=presigned["fields"],
        max_size_bytes=rule.max_size_bytes,
        expires_in=EXPIRES_IN,
        public_url=public_url,
    )
