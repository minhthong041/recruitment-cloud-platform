"""Cột Full-text Search cho bảng jobs (thiết kế: ghi chú trong docs/db/job-db.md).

`search_vector` là cột tsvector GENERATED ... STORED nên PostgreSQL tự cập nhật khi title/description/
requirements đổi; model Django không khai báo cột này (ORM không ghi vào nó). Truy vấn ở Đợt 3.
Cấu hình 'simple' vì PostgreSQL không có từ điển tiếng Việt: không bỏ dấu, không tách từ gốc.

Chỉ chạy trên PostgreSQL. Test/CI dùng SQLite thì bỏ qua (SQLite không có tsvector).
"""

from django.db import migrations

FORWARD_SQL = [
    """
    ALTER TABLE jobs ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', coalesce(title, '')), 'A')
        || setweight(
            to_tsvector('simple', coalesce(description, '') || ' ' || coalesce(requirements, '')),
            'B'
        )
    ) STORED
    """,
    "CREATE INDEX idx_jobs_search_vector ON jobs USING GIN (search_vector)",
]

REVERSE_SQL = [
    "DROP INDEX IF EXISTS idx_jobs_search_vector",
    "ALTER TABLE jobs DROP COLUMN IF EXISTS search_vector",
]


def _run(statements):
    def run(apps, schema_editor):
        if schema_editor.connection.vendor != "postgresql":
            return
        for sql in statements:
            schema_editor.execute(sql)

    return run


class Migration(migrations.Migration):
    dependencies = [("jobs", "0001_initial")]

    operations = [migrations.RunPython(_run(FORWARD_SQL), _run(REVERSE_SQL))]
