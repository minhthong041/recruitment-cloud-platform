"""Full-text Search cho tin tuyển dụng (cột `jobs.search_vector`, migration 0002).

PostgreSQL: tsvector + GIN, khớp theo tiền tố từng từ, xếp hạng bằng ts_rank (tiêu đề trọng số A
cao hơn mô tả/yêu cầu trọng số B). SQLite (test/CI) không có tsvector nên dùng `icontains` để
kiểm tra logic API; thứ hạng chỉ có ý nghĩa trên PostgreSQL.
"""

import re

from django.db import connection
from django.db.models import BooleanField, FloatField, Q
from django.db.models.expressions import RawSQL

TOKEN_RE = re.compile(r"\w+", re.UNICODE)
MAX_TOKENS = 10


def tokenize(text):
    """Tách từ (chữ/số), viết thường, bỏ trùng, giữ thứ tự, tối đa MAX_TOKENS từ."""
    seen = []
    for token in TOKEN_RE.findall(text.lower()):
        if token not in seen:
            seen.append(token)
    return seen[:MAX_TOKENS]


def to_tsquery_text(tokens):
    """`python dev` → `python:* & dev:*` (từ chỉ gồm \\w nên không chèn được toán tử tsquery)."""
    return " & ".join(f"{token}:*" for token in tokens)


def apply_search(queryset, text):
    """Lọc theo từ khóa; thêm `rank` (điểm liên quan) khi chạy trên PostgreSQL."""
    tokens = tokenize(text)
    if not tokens:
        return queryset
    if connection.vendor != "postgresql":
        condition = Q()
        for token in tokens:
            condition &= (
                Q(title__icontains=token)
                | Q(description__icontains=token)
                | Q(requirements__icontains=token)
            )
        return queryset.filter(condition)
    query = to_tsquery_text(tokens)
    match = RawSQL(
        "jobs.search_vector @@ to_tsquery('simple', %s)", [query], output_field=BooleanField()
    )
    rank = RawSQL(
        "ts_rank(jobs.search_vector, to_tsquery('simple', %s))", [query], output_field=FloatField()
    )
    return queryset.alias(matches=match).filter(matches=True).annotate(rank=rank)


def has_rank(queryset):
    return "rank" in queryset.query.annotations
