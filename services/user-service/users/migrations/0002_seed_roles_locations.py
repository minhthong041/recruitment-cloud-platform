"""Nạp dữ liệu danh mục cố định để local và AWS giống nhau.

- roles: candidate, employer (trùng tên nhóm Cognito).
- provinces.json: 34 tỉnh/thành, cùng bộ mã với job-service (jobs/data/provinces.json).
- wards.json: 3.321 xã/phường/đặc khu theo danhmuchanhchinh.nso.gov.vn (lấy ngày 01/12/2026).

Dùng update_or_create theo khóa tự nhiên nên chạy lại không tạo bản ghi trùng.
Muốn cập nhật dữ liệu: sửa JSON rồi tạo migration mới gọi lại `seed` (không sửa migration này).
"""

import json
from pathlib import Path

from django.db import migrations

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
ROLES = ["candidate", "employer"]


def _load(name):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def seed(apps, schema_editor):
    Role = apps.get_model("users", "Role")
    Province = apps.get_model("users", "Province")
    Ward = apps.get_model("users", "Ward")

    for name in ROLES:
        Role.objects.get_or_create(name=name)

    for item in _load("provinces.json"):
        Province.objects.update_or_create(code=item["code"], defaults={"name": item["name"]})

    wards = _load("wards.json")
    existing = set(Ward.objects.values_list("code", flat=True))
    # Lần chạy đầu tạo hàng loạt cho nhanh (3.321 dòng); lần sau chỉ cập nhật tên/tỉnh nếu đổi.
    Ward.objects.bulk_create(
        [
            Ward(code=w["code"], province_id=w["province_code"], name=w["name"])
            for w in wards
            if w["code"] not in existing
        ],
        batch_size=500,
    )
    for w in wards:
        if w["code"] in existing:
            Ward.objects.filter(code=w["code"]).update(
                province_id=w["province_code"], name=w["name"]
            )


class Migration(migrations.Migration):
    dependencies = [("users", "0001_initial")]

    # Không xóa dữ liệu khi rollback: bảng có thể đã được user/địa chỉ tham chiếu (PROTECT).
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
