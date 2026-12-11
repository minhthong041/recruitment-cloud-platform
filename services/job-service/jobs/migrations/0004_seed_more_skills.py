"""Bổ sung danh mục kỹ năng ngoài IT (kinh doanh, marketing, kế toán, nhân sự, cơ khí, logistics,
nhà hàng – khách sạn) để dữ liệu mẫu và người dùng thật có đủ kỹ năng chọn.

Dữ liệu ở jobs/data/skills_extra.json. Kỹ năng chỉ thêm, không xóa (candidate_skills.skill_id bên
user-service không có FK nên xóa sẽ để lại id mồ côi), vì vậy rollback không làm gì.
"""

import json
from pathlib import Path

from django.db import migrations

DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "skills_extra.json"


def seed(apps, schema_editor):
    Skill = apps.get_model("jobs", "Skill")
    for item in json.loads(DATA_FILE.read_text(encoding="utf-8")):
        Skill.objects.update_or_create(slug=item["slug"], defaults={"name": item["name"]})


class Migration(migrations.Migration):
    dependencies = [("jobs", "0003_seed_catalog")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
