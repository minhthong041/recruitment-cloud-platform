from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.clients import create_http_client
from app.errors import install_error_handlers
from app.routers import events, health, recommendations

API_PREFIX = "/api/recommendations"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Một AsyncClient cho cả service: tái dùng kết nối và cấu hình TLS giữa các request.
    async with create_http_client() as http_client:
        app.state.http_client = http_client
        yield


app = FastAPI(
    title="Recommendation Service",
    lifespan=lifespan,
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)
install_error_handlers(app)  # lỗi validate trả 400 {field: [msg]} giống User/Job Service

app.include_router(health.router, prefix=API_PREFIX)
app.include_router(events.router, prefix=API_PREFIX)
app.include_router(recommendations.router, prefix=API_PREFIX)
