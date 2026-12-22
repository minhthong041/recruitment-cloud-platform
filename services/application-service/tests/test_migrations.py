"""Kiểm tra migration Alembic.

- Test offline luôn chạy: sinh SQL bằng `alembic upgrade head --sql`, không cần database.
- Test với PostgreSQL thật chỉ chạy khi có biến TEST_DATABASE_URL,
  ví dụ sau khi `docker compose up -d postgres`:
  TEST_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5433/application_test
  Database đó phải tồn tại, trống và có tên kết thúc bằng `_test`; test nâng lên head rồi hạ về base
  (xóa bảng), nên tự dừng nếu thấy tên hoặc dữ liệu không đúng để tránh trỏ nhầm vào application_db.
"""

import asyncio
import io
import os
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from app import models  # noqa: F401
from app.db import Base

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")


def _config(url: str, output: io.StringIO | None = None) -> Config:
    cfg = Config(str(ALEMBIC_INI), output_buffer=output)
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    cfg.attributes["configure_logger"] = False
    return cfg


def test_migrations_form_a_single_chain():
    script = ScriptDirectory.from_config(_config("postgresql+asyncpg://x@localhost/x"))
    assert len(script.get_heads()) == 1, "Có nhiều head: cần `alembic merge`"


def test_offline_upgrade_generates_expected_sql():
    output = io.StringIO()
    command.upgrade(_config("postgresql+asyncpg://x@localhost/x", output), "head", sql=True)
    sql = output.getvalue()

    assert "CREATE TYPE application_status AS ENUM" in sql
    assert "CREATE TABLE applications" in sql
    assert "CREATE TABLE application_status_histories" in sql
    assert "uq_applications_job_candidate" in sql
    assert "ON DELETE CASCADE" in sql


def test_models_have_expected_tables():
    assert set(Base.metadata.tables) == {
        "applications",
        "application_status_histories",
        "interviews",
    }


async def _schema_diff(url: str):
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:

            def diff(sync_conn):
                ctx = MigrationContext.configure(sync_conn, opts={"compare_type": True})
                return compare_metadata(ctx, Base.metadata), inspect(sync_conn).get_table_names()

            return await conn.run_sync(diff)
    finally:
        await engine.dispose()


def unsafe_database_reason(url: str, tables: list[str]) -> str | None:
    """Lý do không được chạy migration lên/xuống trên database này, hoặc None nếu an toàn."""
    name = make_url(url).database or ""
    if not name.endswith("_test"):
        return f"Tên database '{name}' không kết thúc bằng '_test'"
    if tables:
        return f"Database '{name}' không trống, đang có bảng: {sorted(tables)}"
    return None


@pytest.mark.parametrize(
    ("url", "tables", "unsafe"),
    [
        ("postgresql+asyncpg://u:p@localhost:5433/application_test", [], False),
        ("postgresql+asyncpg://u:p@localhost:5433/application_db", [], True),
        ("postgresql+asyncpg://u:p@localhost:5433/application_test", ["applications"], True),
        ("postgresql+asyncpg://u:p@localhost:5433/application_test", ["alembic_version"], True),
    ],
)
def test_unsafe_database_guard(url, tables, unsafe):
    assert (unsafe_database_reason(url, tables) is not None) == unsafe


@pytest.mark.skipif(not TEST_DATABASE_URL, reason="Cần TEST_DATABASE_URL trỏ tới PostgreSQL trống")
def test_upgrade_matches_models_and_downgrade_cleans_up():
    # Kiểm tra TRƯỚC khi đụng vào database: downgrade base sẽ xóa bảng và dữ liệu.
    _, existing_tables = asyncio.run(_schema_diff(TEST_DATABASE_URL))
    reason = unsafe_database_reason(TEST_DATABASE_URL, existing_tables)
    if reason:
        pytest.fail(
            f"Dừng để tránh mất dữ liệu: {reason}. Hãy trỏ TEST_DATABASE_URL vào DB _test trống."
        )

    cfg = _config(TEST_DATABASE_URL)

    command.upgrade(cfg, "head")
    try:
        diff, tables = asyncio.run(_schema_diff(TEST_DATABASE_URL))
        assert diff == [], f"Model và migration lệch nhau: {diff}"
        assert {"applications", "application_status_histories", "interviews"} <= set(tables)
        asyncio.run(_check_interview_constraints(TEST_DATABASE_URL))
    finally:
        command.downgrade(cfg, "base")
        # downgrade giữ lại bảng alembic_version; xóa để lần chạy sau database vẫn trống.
        asyncio.run(_drop_alembic_version(TEST_DATABASE_URL))

    _, tables = asyncio.run(_schema_diff(TEST_DATABASE_URL))
    assert tables == []


async def _insert_interview(conn, application_id, status: str, duration: int = 30) -> None:
    await conn.execute(
        text(
            "INSERT INTO interviews (id, application_id, scheduled_at, duration_minutes, mode,"
            " location, status) VALUES (gen_random_uuid(), :app, now(), :dur, 'Online', 'x',"
            " CAST(:status AS interview_status))"
        ),
        {"app": application_id, "dur": duration, "status": status},
    )


async def _check_interview_constraints(url: str) -> None:
    """Một lịch chưa hủy mỗi hồ sơ; lịch Cancelled không tính; thời lượng 15–480 phút."""
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            trans = await conn.begin()
            try:
                app_id = (
                    await conn.execute(
                        text(
                            "INSERT INTO applications (id, job_id, job_title, employer_id,"
                            " candidate_id, candidate_email, candidate_name, cv_key)"
                            " VALUES (gen_random_uuid(), gen_random_uuid(), 't', gen_random_uuid(),"
                            " gen_random_uuid(), 'a@b.c', 'n', 'k') RETURNING id"
                        )
                    )
                ).scalar_one()

                await _insert_interview(conn, app_id, "Cancelled")
                await _insert_interview(conn, app_id, "Cancelled")  # nhiều lịch hủy: hợp lệ
                await _insert_interview(conn, app_id, "Proposed")  # lịch chưa hủy đầu tiên: hợp lệ

                for status, duration in (("Confirmed", 30), ("Proposed", 14), ("Proposed", 481)):
                    nested = await conn.begin_nested()
                    with pytest.raises(IntegrityError):
                        await _insert_interview(conn, app_id, status, duration)
                    await nested.rollback()
            finally:
                await trans.rollback()
    finally:
        await engine.dispose()


async def _drop_alembic_version(url: str) -> None:
    engine = create_async_engine(url)
    try:
        async with engine.begin() as conn:
            await conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
    finally:
        await engine.dispose()
