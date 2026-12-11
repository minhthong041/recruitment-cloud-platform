"""Full-text Search cho tin tuyển dụng (cột `jobs.search_vector`, migration 0002, 0005, 0006).

PostgreSQL: tsvector + GIN, khớp theo tiền tố từng từ, xếp hạng bằng ts_rank (tiêu đề trọng số A
cao hơn mô tả/yêu cầu trọng số B). SQLite (test/CI) không có tsvector nên dùng `icontains` để
kiểm tra logic API; thứ hạng chỉ có ý nghĩa trên PostgreSQL.

Từ có gạch nối (việc 56): "front-end", "front end" và "frontend" ra cùng kết quả.
- Phía dữ liệu: `search_vector` chứa cả bản gốc lẫn bản bỏ gạch nối giữa hai chữ ("Front-end" có
  lexeme `front-end`, `front`, `end` và `frontend`), xem migration 0005.
- Phía truy vấn: từ có gạch nối khớp "đủ các phần" hoặc "bản viết liền"; hai từ liền nhau viết
  cách ("front end") còn được thử thêm bản viết liền ("frontend").

Không dấu (việc 57): "ke toan" và "kế toán" ra cùng nhóm tin. `search_vector` chứa thêm bản bỏ dấu
(`jobs_unaccent`, extension `unaccent`, migration 0006). Câu tìm kiếm không bỏ dấu: từ gõ không dấu
khớp bản bỏ dấu, từ gõ có dấu chỉ khớp đúng dấu (bỏ dấu cả câu thì "kế toán" khớp nhầm "an toàn").
Câu tìm kiếm được chuẩn hóa NFC để chữ có dấu tổ hợp (NFD) khớp dữ liệu. SQLite không có `unaccent`:
ở đó vẫn so khớp có dấu.
"""

import re
import unicodedata

from django.db import connection
from django.db.models import BooleanField, FloatField, Q
from django.db.models.expressions import RawSQL

HAS_WORD_CHAR_RE = re.compile(r"[^\W_]", re.UNICODE)  # có ít nhất một chữ/số (không tính "_")
EDGE_PUNCT_RE = re.compile(r"^\W+|\W+$", re.UNICODE)
MAX_TOKENS = 10
SEARCH_FIELDS = ("title", "description", "requirements")


def _clean(raw):
    token = EDGE_PUNCT_RE.sub("", raw)
    return token if HAS_WORD_CHAR_RE.search(token) else ""


def tokenize(text):
    """Tách theo khoảng trắng, viết thường, bỏ dấu câu ở hai đầu, bỏ từ không có chữ/số,
    bỏ trùng, giữ thứ tự, tối đa MAX_TOKENS từ. Mỗi từ trả về dạng danh sách các phần tách theo
    `-` (`front-end` → `["front", "end"]`, `python` → `["python"]`).

    Không tách theo `\\w+` vì PostgreSQL (parser `simple`) giữ `node.js`, `asp.net` là một lexeme:
    để nguyên từng phần, đặt trong dấu nháy để PostgreSQL tự tách bằng parser của `search_vector`.
    """
    seen = []
    words = []
    for raw in text.lower().split():
        token = _clean(raw)
        if not token or token in seen:
            continue
        parts = [part for part in map(_clean, token.split("-")) if part]
        if parts:
            seen.append(token)
            words.append(parts)
    return words[:MAX_TOKENS]


def _term(parts):
    """Một từ = danh sách phương án (OR), mỗi phương án là danh sách phần phải có đủ (AND)."""
    if len(parts) == 1:
        return [parts]
    return [parts, ["".join(parts)]]


def build_variants(words):
    """Các cách hiểu câu tìm kiếm (OR): cách gốc, và mỗi cặp từ đơn liền nhau được viết liền.

    Kết quả: danh sách biến thể; biến thể = danh sách term (AND); term xem `_term`.
    """
    variants = [[_term(parts) for parts in words]]
    for i in range(len(words) - 1):
        if len(words[i]) == 1 and len(words[i + 1]) == 1:
            merged = words[:i] + [[words[i][0] + words[i + 1][0]]] + words[i + 2 :]
            variants.append([_term(parts) for parts in merged])
    return variants


def to_tsquery_text(words):
    """`front-end` → `((('front':* & 'end':*) | ('frontend':*)))` (mỗi biến thể một cặp ngoặc).

    Escape `\\` và `'` nên không chèn được toán tử.
    """

    def quote(token):
        return "'" + token.replace("\\", "\\\\").replace("'", "''") + "'"

    def render_option(option):
        return "(" + " & ".join(f"{quote(part)}:*" for part in option) + ")"

    def render_term(term):
        return "(" + " | ".join(render_option(option) for option in term) + ")"

    return " | ".join(
        "(" + " & ".join(render_term(term) for term in variant) + ")"
        for variant in build_variants(words)
    )


def _contains(part):
    condition = Q()
    for field in SEARCH_FIELDS:
        condition |= Q(**{f"{field}__icontains": part})
    return condition


def to_q(words):
    """Bản SQLite của `to_tsquery_text` (cùng cấu trúc biến thể, so khớp bằng `icontains`)."""
    query = Q()
    for variant in build_variants(words):
        variant_q = Q()
        for term in variant:
            term_q = Q()
            for option in term:
                option_q = Q()
                for part in option:
                    option_q &= _contains(part)
                term_q |= option_q
            variant_q &= term_q
        query |= variant_q
    return query


def apply_search(queryset, text):
    """Lọc theo từ khóa; thêm `rank` (điểm liên quan) khi chạy trên PostgreSQL."""
    words = tokenize(unicodedata.normalize("NFC", text))
    if not words:
        return queryset
    if connection.vendor != "postgresql":
        return queryset.filter(to_q(words))
    query = to_tsquery_text(words)
    match = RawSQL(
        "jobs.search_vector @@ to_tsquery('simple', %s)", [query], output_field=BooleanField()
    )
    rank = RawSQL(
        "ts_rank(jobs.search_vector, to_tsquery('simple', %s))", [query], output_field=FloatField()
    )
    return queryset.alias(matches=match).filter(matches=True).annotate(rank=rank)


def has_rank(queryset):
    return "rank" in queryset.query.annotations
