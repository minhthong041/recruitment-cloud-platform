from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/api/applications/health")
    assert response.status_code == 200
    assert response.json() == {"service": "application-service", "status": "ok"}
