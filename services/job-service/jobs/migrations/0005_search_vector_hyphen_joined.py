"""Dựng lại `jobs.search_vector` để từ có gạch nối khớp cả bản viết liền (việc 56).

Mỗi văn bản được đưa vào hai lần: bản gốc ("Front-end" → `front-end`, `front`, `end`) và bản bỏ
gạch nối giữa hai chữ ("frontend"), nên tìm "frontend" vẫn ra tin ghi "Front-end". Mọi từ đều lặp
đúng hai lần nên thứ tự ts_rank giữa các tin không đổi.

PostgreSQL không cho sửa biểu thức của cột GENERATED (bản 16), nên xóa rồi tạo lại cột và index
trong cùng một transaction của migration: code cũ và mới đều chỉ đọc `search_vector`, không có lúc
nào thiếu cột. Chỉ chạy trên PostgreSQL; SQLite (test/CI) bỏ qua.
"""

from django.db import migrations


def document(text_sql):
    joined = rf"regexp_replace({text_sql}, '(\w)-(?=\w)', '\1', 'g')"
    return f"{text_sql} || ' ' || {joined}"


TITLE = "coalesce(title, '')"
BODY = "coalesce(description, '') || ' ' || coalesce(requirements, '')"

OLD_EXPRESSION = f"""
    setweight(to_tsvector('simple', {TITLE}), 'A')
    || setweight(to_tsvector('simple', {BODY}), 'B')
"""

NEW_EXPRESSION = f"""
    setweight(to_tsvector('simple', {document(TITLE)}), 'A')
    || setweight(to_tsvector('simple', {document(f"({BODY})")}), 'B')
"""


def rebuild(expression):
    return [
        "DROP INDEX IF EXISTS idx_jobs_search_vector",
        "ALTER TABLE jobs DROP COLUMN IF EXISTS search_vector",
        f"ALTER TABLE jobs ADD COLUMN search_vector tsvector GENERATED ALWAYS AS ({expression}) STORED",
        "CREATE INDEX idx_jobs_search_vector ON jobs USING GIN (search_vector)",
    ]


def _run(statements):
    def run(apps, schema_editor):
        if schema_editor.connection.vendor != "postgresql":
            return
        for sql in statements:
            schema_editor.execute(sql)

    return run


class Migration(migrations.Migration):
    dependencies = [("jobs", "0004_seed_more_skills")]

    operations = [
        migrations.RunPython(_run(rebuild(NEW_EXPRESSION)), _run(rebuild(OLD_EXPRESSION)))
    ]
