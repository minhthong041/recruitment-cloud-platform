from fastapi import FastAPI

from app.errors import install_error_handlers
from app.routers import events, health

API_PREFIX = "/api/recommendations"

app = FastAPI(
    title="Recommendation Service",
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)
install_error_handlers(app)  # lỗi validate trả 400 {field: [msg]} giống User/Job Service

app.include_router(health.router, prefix=API_PREFIX)
app.include_router(events.router, prefix=API_PREFIX)
