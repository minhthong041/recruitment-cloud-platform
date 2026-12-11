"""Tìm kiếm không dấu bằng extension `unaccent` (việc 57): "ke toan" và "kế toán" ra cùng kết quả.

- Bật extension `unaccent` (RDS PostgreSQL 13+ coi đây là trusted extension: chủ database tạo được,
  không cần superuser). Local docker dùng tài khoản postgres nên cũng chạy được.
- `unaccent()` chỉ là STABLE nên không dùng trực tiếp trong cột GENERATED: bọc trong hàm
  `jobs_unaccent(text)` IMMUTABLE, gọi dạng có từ điển cố định (`public.unaccent`).
- Dựng lại `search_vector` giống migration 0005 nhưng mỗi văn bản có thêm bản bỏ dấu ("Kế toán" có
  lexeme `kế`, `toán`, `ke`, `toan`). Câu tìm kiếm giữ nguyên như người dùng gõ: từ không dấu
  ("ke toan") khớp bản bỏ dấu, từ có dấu ("kế toán") chỉ khớp đúng dấu như trước. Không bỏ dấu câu
  tìm kiếm vì "kế toán" sẽ khớp nhầm "thiết kế ... an toàn" (toàn → toan).
- Xóa rồi tạo lại cột và index trong cùng transaction, như 0005.

Chỉ chạy trên PostgreSQL; SQLite (test/CI) bỏ qua.
"""

from django.db import migrations

CREATE_FUNCTION = [
    "CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public",
    """
    CREATE OR REPLACE FUNCTION jobs_unaccent(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$
    """,
]


def document(text_sql):
    joined = rf"regexp_replace({text_sql}, '(\w)-(?=\w)', '\1', 'g')"
    return f"{text_sql} || ' ' || {joined}"


TITLE = "coalesce(title, '')"
BODY = "(coalesce(description, '') || ' ' || coalesce(requirements, ''))"

# Biểu thức của migration 0005 (để quay lại).
OLD_EXPRESSION = f"""
    setweight(to_tsvector('simple', {document(TITLE)}), 'A')
    || setweight(to_tsvector('simple', {document(BODY)}), 'B')
"""



def with_unaccented(text_sql):
    return f"{text_sql} || ' ' || jobs_unaccent({text_sql})"


NEW_EXPRESSION = f"""
    setweight(to_tsvector('simple', {with_unaccented(f"({document(TITLE)})")}), 'A')
    || setweight(to_tsvector('simple', {with_unaccented(f"({document(BODY)})")}), 'B')
"""


def rebuild(expression):
    return [
        "DROP INDEX IF EXISTS idx_jobs_search_vector",
        "ALTER TABLE jobs DROP COLUMN IF EXISTS search_vector",
        f"ALTER TABLE jobs ADD COLUMN search_vector tsvector GENERATED ALWAYS AS ({expression}) STORED",
        "CREATE INDEX idx_jobs_search_vector ON jobs USING GIN (search_vector)",
    ]


FORWARD_SQL = CREATE_FUNCTION + rebuild(NEW_EXPRESSION)
# Giữ extension khi quay lại (có thể đã có từ trước hoặc được dùng ở chỗ khác); chỉ xóa hàm bọc.
REVERSE_SQL = rebuild(OLD_EXPRESSION) + ["DROP FUNCTION IF EXISTS jobs_unaccent(text)"]


def _run(statements):
    def run(apps, schema_editor):
        if schema_editor.connection.vendor != "postgresql":
            return
        for sql in statements:
            schema_editor.execute(sql)

    return run


class Migration(migrations.Migration):
    dependencies = [("jobs", "0005_search_vector_hyphen_joined")]

    operations = [migrations.RunPython(_run(FORWARD_SQL), _run(REVERSE_SQL))]
