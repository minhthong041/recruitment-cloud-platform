"""Kiểm tra migration Alembic.

- Test offline luôn chạy: sinh SQL bằng `alembic upgrade head --sql`, không cần database.
- Test với PostgreSQL thật chỉ chạy khi có biến TEST_DATABASE_URL,
  ví dụ sau khi `docker compose up -d postgres`:
  TEST_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5433/application_test
  Database đó phải tồn tại và trống; test nâng lên head rồi hạ về base.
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
from sqlalchemy import inspect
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
    assert set(Base.metadata.tables) == {"applications", "application_status_histories"}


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


@pytest.mark.skipif(not TEST_DATABASE_URL, reason="Cần TEST_DATABASE_URL trỏ tới PostgreSQL trống")
def test_upgrade_matches_models_and_downgrade_cleans_up():
    cfg = _config(TEST_DATABASE_URL)

    command.upgrade(cfg, "head")
    try:
        diff, tables = asyncio.run(_schema_diff(TEST_DATABASE_URL))
        assert diff == [], f"Model và migration lệch nhau: {diff}"
        assert {"applications", "application_status_histories"} <= set(tables)
    finally:
        command.downgrade(cfg, "base")

    _, tables = asyncio.run(_schema_diff(TEST_DATABASE_URL))
    assert set(tables) <= {"alembic_version"}
