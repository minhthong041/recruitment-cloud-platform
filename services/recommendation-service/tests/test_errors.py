import uuid

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.errors import install_error_handlers
from app.main import app


class _Body(BaseModel):
    job_id: uuid.UUID
    cv_key: str


def _client():
    demo = FastAPI()
    install_error_handlers(demo)

    @demo.post("/items")
    async def create(body: _Body, page: int = 1):
        return {"ok": True}

    return TestClient(demo)


def test_main_app_installs_handler():
    from fastapi.exceptions import RequestValidationError

    assert RequestValidationError in app.exception_handlers


def test_invalid_body_returns_400_with_field_errors():
    response = _client().post("/items", json={"job_id": "not-a-uuid"})

    assert response.status_code == 400
    body = response.json()
    assert set(body) == {"job_id", "cv_key"}
    assert all(isinstance(messages, list) and messages for messages in body.values())


def test_invalid_query_param_uses_param_name():
    response = _client().post("/items?page=abc", json={"job_id": str(uuid.uuid4()), "cv_key": "k"})

    assert response.status_code == 400
    assert list(response.json()) == ["page"]


def test_body_that_is_not_an_object_goes_to_non_field_errors():
    response = _client().post("/items", json=["wrong"])

    assert response.status_code == 400
    assert list(response.json()) == ["non_field_errors"]
