from fastapi import FastAPI

from app.routers import health

API_PREFIX = "/api/recommendations"

app = FastAPI(
    title="Recommendation Service",
    docs_url=f"{API_PREFIX}/docs",
    openapi_url=f"{API_PREFIX}/openapi.json",
)

app.include_router(health.router, prefix=API_PREFIX)
