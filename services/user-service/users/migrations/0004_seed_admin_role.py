"""Thêm vai trò admin (trùng tên nhóm Cognito) để GET /api/users/me của quản trị viên không lỗi."""

from django.db import migrations


def seed(apps, schema_editor):
    apps.get_model("users", "Role").objects.get_or_create(name="admin")


class Migration(migrations.Migration):
    dependencies = [("users", "0003_email_lower_index")]

    # Không xóa khi rollback: dòng này có thể đã được users tham chiếu (PROTECT).
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
