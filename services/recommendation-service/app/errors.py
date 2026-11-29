"""Đổi lỗi validate của FastAPI (422) về dạng của DRF (400) để frontend chỉ cần một cách đọc lỗi.

FastAPI: 422 {"detail": [{"loc": ["body", "job_id"], "msg": "...", "type": "..."}]}
Sau khi đổi: 400 {"job_id": ["..."]}; lỗi không gắn với trường nào nằm ở "non_field_errors".
"""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

# Phần đầu của `loc` cho biết lỗi nằm ở đâu trong request, không phải tên trường.
_LOCATIONS = {"body", "query", "path", "header", "cookie"}


def validation_errors_to_fields(errors) -> dict[str, list[str]]:
    fields: dict[str, list[str]] = {}
    for error in errors:
        loc = list(error.get("loc", ()))
        if loc and loc[0] in _LOCATIONS:
            loc = loc[1:]
        field = ".".join(str(part) for part in loc) or "non_field_errors"
        fields.setdefault(field, []).append(error.get("msg", "Giá trị không hợp lệ."))
    return fields


async def _validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=400, content=validation_errors_to_fields(exc.errors()))


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(RequestValidationError, _validation_exception_handler)
