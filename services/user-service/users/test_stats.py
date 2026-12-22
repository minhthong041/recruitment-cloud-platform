"""Test API thống kê tài khoản cho quản trị viên (việc 77)."""

from datetime import timedelta

from django.utils import timezone

from users.models import Role, User
from users.test_api import ApiTestCase
from users.tests import make_user


class UserStatsTests(ApiTestCase):
    def test_admin_gets_counts(self):
        make_user(Role.CANDIDATE)
        make_user(Role.CANDIDATE)
        make_user(Role.EMPLOYER)
        locked = make_user(Role.EMPLOYER, is_active=False)
        old = make_user(Role.CANDIDATE)
        User.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=30))
        self.as_user("admin")
        response = self.client.get("/api/users/stats")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "total": 5,
                "by_role": {"candidate": 3, "employer": 2, "admin": 0},
                "active": 4,
                "locked": 1,
                "new_last_7_days": 4,
            },
        )
        self.assertFalse(User.objects.get(pk=locked.pk).is_active)

    def test_empty_database_returns_zeros(self):
        self.as_user("admin")
        body = self.client.get("/api/users/stats").json()
        self.assertEqual(body["total"], 0)
        self.assertEqual(body["by_role"], {"candidate": 0, "employer": 0, "admin": 0})

    def test_other_roles_get_403_and_anonymous_401(self):
        for groups in ("employer", "candidate", "none", None):
            self.as_user(groups)
            self.assertEqual(self.client.get("/api/users/stats").status_code, 403, groups)
        self.client.credentials()
        self.assertEqual(self.client.get("/api/users/stats").status_code, 401)
