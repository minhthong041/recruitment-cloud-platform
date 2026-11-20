from django.test import SimpleTestCase


class HealthCheckTests(SimpleTestCase):
    def test_health_returns_ok(self):
        response = self.client.get("/api/users/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"service": "user-service", "status": "ok"})
