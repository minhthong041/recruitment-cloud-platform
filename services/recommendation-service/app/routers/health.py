from fastapi import APIRouter

from app.config import settings

router = APIRouter(tags=["health"])


@router.get("/health")
async def health():
    """Health check cho ALB target group và kiểm tra nhanh khi deploy."""
    return {"service": settings.service_name, "status": "ok"}
