"""Nạp dữ liệu danh mục cố định để local và AWS giống nhau.

Dữ liệu nằm trong jobs/data/*.json (provinces.json dùng chung bộ mã với user-service).
Dùng update_or_create theo khóa tự nhiên (code/name/slug) nên chạy lại không tạo bản ghi trùng.
Muốn thêm dữ liệu sau này: sửa JSON rồi tạo migration mới gọi lại `seed` (không sửa migration này).
"""

import json
from pathlib import Path

from django.db import migrations

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def _load(name):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def seed(apps, schema_editor):
    Province = apps.get_model("jobs", "Province")
    Currency = apps.get_model("jobs", "Currency")
    WorkModel = apps.get_model("jobs", "WorkModel")
    Skill = apps.get_model("jobs", "Skill")

    for item in _load("provinces.json"):
        Province.objects.update_or_create(code=item["code"], defaults={"name": item["name"]})

    catalog = _load("catalog.json")
    for item in catalog["currencies"]:
        Currency.objects.update_or_create(code=item["code"], defaults={"name": item["name"]})
    for item in catalog["work_models"]:
        WorkModel.objects.get_or_create(name=item["name"])
    for item in catalog["skills"]:
        Skill.objects.update_or_create(slug=item["slug"], defaults={"name": item["name"]})


class Migration(migrations.Migration):
    dependencies = [("jobs", "0002_jobs_search_vector")]

    # Không xóa dữ liệu khi rollback: bảng có thể đã được job tham chiếu (PROTECT).
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
