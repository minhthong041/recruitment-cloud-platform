import uuid
from datetime import timedelta
from unittest.mock import call, patch

from botocore.exceptions import ClientError, ReadTimeoutError
from django.test import override_settings
from django.utils import timezone

from users.models import Role
from users.test_api import ApiTestCase
from users.tests import make_user

POOL = "us-east-1_Example"


@override_settings(COGNITO_USER_POOL_ID=POOL)
class AccountStatusTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        factory = patch("users.cognito_client.boto3.client")
        self.factory = factory.start()
        self.addCleanup(factory.stop)
        self.cognito = self.factory.return_value
        self.cognito.admin_list_groups_for_user.return_value = {
            "Groups": [{"GroupName": "employer"}]
        }
        self.target = make_user(Role.EMPLOYER)
        self.url = f"/api/users/{self.target.id}"

    def change(self, action, **body):
        return self.client.patch(f"{self.url}/{action}", body, format="json")

    def test_lock_then_unlock(self):
        self.as_user(Role.ADMIN)
        sub = str(self.target.id)
        response = self.change("lock", reason="  Vi phạm  ")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"id": sub, "is_active": False, "lock_reason": "Vi phạm"})
        self.target.refresh_from_db()
        self.assertFalse(self.target.is_active)
        self.assertEqual(self.target.lock_reason, "Vi phạm")
        self.assertEqual(self.client.get("/api/users/stats").json()["locked"], 1)

        response = self.change("unlock")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"id": sub, "is_active": True, "lock_reason": None})
        self.target.refresh_from_db()
        self.assertTrue(self.target.is_active)
        self.assertIsNone(self.target.lock_reason)
        self.assertEqual(
            self.cognito.method_calls,
            [
                call.admin_list_groups_for_user(UserPoolId=POOL, Username=sub),
                call.admin_disable_user(UserPoolId=POOL, Username=sub),
                call.admin_enable_user(UserPoolId=POOL, Username=sub),
            ],
        )

    def test_cannot_lock_another_admin(self):
        self.as_user(Role.ADMIN)
        other = make_user(Role.ADMIN)
        self.url = f"/api/users/{other.id}"
        self.assertEqual(self.change("lock", reason="Spam").status_code, 403)
        other.refresh_from_db()
        self.assertTrue(other.is_active)
        self.assertIsNone(other.lock_reason)
        self.factory.assert_not_called()

    def test_cognito_admin_protected_even_if_local_role_is_stale(self):
        self.as_user(Role.ADMIN)
        self.cognito.admin_list_groups_for_user.side_effect = [
            {"Groups": [{"GroupName": "employer"}], "NextToken": "next"},
            {"Groups": [{"GroupName": "admin"}]},
        ]
        self.assertEqual(self.change("lock", reason="Spam").status_code, 403)
        self.target.refresh_from_db()
        self.assertTrue(self.target.is_active)
        self.assertIsNone(self.target.lock_reason)
        self.cognito.admin_disable_user.assert_not_called()

    def test_group_lookup_failure_prevents_lock(self):
        self.as_user(Role.ADMIN)
        self.cognito.admin_list_groups_for_user.side_effect = ReadTimeoutError(
            endpoint_url="https://example.invalid"
        )
        self.assertEqual(self.change("lock", reason="Spam").status_code, 503)
        self.target.refresh_from_db()
        self.assertTrue(self.target.is_active)
        self.cognito.admin_disable_user.assert_not_called()

    def test_permissions(self):
        for action in ("lock", "unlock"):
            self.client.credentials()
            self.assertEqual(self.change(action).status_code, 401)
            for role in ("candidate", "employer", "candidate,admin", "none"):
                self.as_user(role)
                self.assertEqual(self.change(action, reason="Spam").status_code, 403)
        self.factory.assert_not_called()

    def test_invalid_reason(self):
        self.as_user(Role.ADMIN)
        for data in [{}, {"reason": None}, {"reason": "  "}, {"reason": 42}, {"reason": "x" * 501}]:
            self.assertEqual(self.change("lock", **data).status_code, 400)
        self.factory.assert_not_called()

    def test_self_lock_and_unknown_target(self):
        self.as_user(Role.ADMIN, sub=self.target.id)
        self.assertEqual(self.change("lock", reason="Spam").status_code, 403)
        self.url = f"/api/users/{uuid.uuid4()}"
        for action in ("lock", "unlock"):
            self.assertEqual(self.change(action, reason="Spam").status_code, 404)
        self.factory.assert_not_called()

    @override_settings(COGNITO_USER_POOL_ID="")
    def test_missing_pool_fails_closed(self):
        self.as_user(Role.ADMIN)
        self.assertEqual(self.change("lock", reason="Spam").status_code, 503)
        self.target.refresh_from_db()
        self.assertTrue(self.target.is_active)
        self.factory.assert_not_called()

    def test_cognito_errors_roll_back_and_allow_retry(self):
        self.as_user(Role.ADMIN)
        self.cognito.admin_disable_user.side_effect = [
            ReadTimeoutError(endpoint_url="https://example.invalid"),
            None,
        ]
        self.assertEqual(self.change("lock", reason="Spam").status_code, 503)
        self.target.refresh_from_db()
        self.assertTrue(self.target.is_active)
        self.assertIsNone(self.target.lock_reason)
        self.assertEqual(self.change("lock", reason="Spam").status_code, 200)
        self.cognito.admin_enable_user.side_effect = ClientError(
            {"Error": {"Code": "AccessDeniedException"}}, "AdminEnableUser"
        )
        self.assertEqual(self.change("unlock").status_code, 503)
        self.target.refresh_from_db()
        self.assertFalse(self.target.is_active)
        self.assertEqual(self.target.lock_reason, "Spam")


class AccountListTests(ApiTestCase):
    url = "/api/users/accounts"

    def test_combined_filters_and_email_case(self):
        self.as_user(Role.ADMIN)
        target = make_user(email="An.Le@example.com", is_active=False)
        make_user(email="an.le2@example.com")
        make_user(Role.EMPLOYER, email="an.le3@example.com", is_active=False)
        make_user(email="other@example.com", is_active=False)
        params = {"q": " AN.le ", "role": "candidate", "is_active": "false"}
        data = self.client.get(self.url, params).json()
        self.assertEqual([row["id"] for row in data["results"]], [str(target.id)])
        self.assertEqual(self.client.get(self.url, {"is_active": "true"}).json()["count"], 1)

    def test_invalid_filters(self):
        self.as_user(Role.ADMIN)
        for params in [{"q": "a" * 201}, {"role": "root"}, {"is_active": "yes"}, {"page": 0}]:
            with self.subTest(params=params):
                self.assertEqual(self.client.get(self.url, params).status_code, 400)

    def test_newest_first_and_relative_links(self):
        self.as_user(Role.ADMIN)
        oldest = make_user()
        oldest.created_at = timezone.now() - timedelta(days=1)
        oldest.save(update_fields=["created_at"])
        for _ in range(20):
            make_user()
        first = self.client.get(self.url, {"role": "candidate"}).json()
        self.assertEqual(len(first["results"]), 20)
        self.assertEqual(first["next"], self.url + "?page=2&role=candidate")
        second = self.client.get(first["next"]).json()
        self.assertEqual(second["previous"], self.url + "?role=candidate")
        self.assertEqual([row["id"] for row in second["results"]], [str(oldest.id)])

    def test_only_admin_can_list_accounts(self):
        url = "/api/users/accounts"
        target = make_user(Role.CANDIDATE)
        self.assertEqual(self.client.get(url).status_code, 401)
        self.as_user(Role.EMPLOYER)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.as_user(Role.ADMIN)
        data = self.client.get(url).json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["id"], str(target.id))
        self.assertEqual(data["results"][0]["role"], "candidate")
