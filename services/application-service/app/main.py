from fastapi import FastAPI

from app.errors import install_error_handlers
from app.routers import applications, health, internal, interviews, uploads

API_PREFIX = "/api/applications"

app = FastAPI(
    title="Application Service",
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)
install_error_handlers(app)  # lỗi validate trả 400 {field: [msg]} giống User/Job Service

app.include_router(health.router, prefix=API_PREFIX)
# /uploads, /internal/*, /mine, /received phải khai báo trước các route /{id}.
app.include_router(uploads.router, prefix=API_PREFIX)
app.include_router(internal.router, prefix=API_PREFIX)
app.include_router(applications.router, prefix=API_PREFIX)
app.include_router(interviews.router, prefix=API_PREFIX)
