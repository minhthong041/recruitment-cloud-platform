import base64
import json
import re
import uuid

import boto3
import pytest
import requests
from botocore.exceptions import NoCredentialsError
from fastapi.testclient import TestClient
from moto import mock_aws

from app.config import settings
from app.main import app
from app.storage import get_s3_client, make_s3_client
from tests.constants import TEST_REGION

CV_BUCKET = "recruitment-cv-test"
MEDIA_BUCKET = "recruitment-media-test"
MEDIA_BASE_URL = "https://d1234abcd.cloudfront.net"
SUB = uuid.UUID("2f0c6a1e-4b7d-4e55-9c1a-8d5b7a1e2c3f")
UUID_RE = r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "cv_bucket_name", CV_BUCKET)
    monkeypatch.setattr(settings, "media_bucket_name", MEDIA_BUCKET)
    monkeypatch.setattr(settings, "media_base_url", MEDIA_BASE_URL + "/")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with mock_aws():
        s3 = make_s3_client()
        app.dependency_overrides[get_s3_client] = lambda: s3
        try:
            yield TestClient(app)
        finally:
            app.dependency_overrides.clear()


def _headers(groups="candidate", sub=SUB):
    return {"x-user-sub": str(sub), "x-user-groups": groups}


def _post(client, purpose, content_type, groups="candidate"):
    return client.post(
        "/api/applications/uploads",
        json={"purpose": purpose, "content_type": content_type},
        headers=_headers(groups),
    )


def _policy(ticket):
    return json.loads(base64.b64decode(ticket["fields"]["policy"]))


def test_cv_upload_ticket_for_candidate(client):
    response = _post(client, "cv", "application/pdf")

    assert response.status_code == 201
    ticket = response.json()
    assert re.fullmatch(rf"cv/{SUB}/{UUID_RE}\.pdf", ticket["key"])
    assert CV_BUCKET in ticket["url"]
    assert ticket["public_url"] is None
    assert ticket["max_size_bytes"] == 5 * 1024 * 1024
    assert ticket["expires_in"] == 300
    assert ticket["fields"]["key"] == ticket["key"]
    assert ticket["fields"]["Content-Type"] == "application/pdf"

    conditions = _policy(ticket)["conditions"]
    assert ["content-length-range", 1, 5 * 1024 * 1024] in conditions
    assert {"Content-Type": "application/pdf"} in conditions
    assert {"bucket": CV_BUCKET} in conditions


def test_avatar_goes_to_media_bucket_with_public_url(client):
    response = _post(client, "avatar", "image/webp")

    assert response.status_code == 201
    ticket = response.json()
    assert re.fullmatch(rf"avatars/{SUB}/{UUID_RE}\.webp", ticket["key"])
    assert MEDIA_BUCKET in ticket["url"]
    assert ticket["public_url"] == f"{MEDIA_BASE_URL}/{ticket['key']}"
    assert ["content-length-range", 1, 2 * 1024 * 1024] in _policy(ticket)["conditions"]


def test_logo_for_employer(client):
    response = _post(client, "logo", "image/png", groups="employer")

    assert response.status_code == 201
    assert re.fullmatch(rf"logos/{SUB}/{UUID_RE}\.png", response.json()["key"])


def test_each_ticket_has_a_new_key(client):
    first = _post(client, "avatar", "image/jpeg").json()["key"]
    second = _post(client, "avatar", "image/jpeg").json()["key"]

    assert first != second
    assert first.endswith(".jpg")


def test_presigned_post_uploads_to_s3(client):
    """Gửi multipart/form-data như trình duyệt (moto chặn `requests`): url + fields dùng được."""
    s3 = boto3.client("s3", region_name=TEST_REGION)
    s3.create_bucket(
        Bucket=CV_BUCKET, CreateBucketConfiguration={"LocationConstraint": TEST_REGION}
    )
    ticket = _post(client, "cv", "application/pdf").json()

    upload = requests.post(
        ticket["url"],
        data=ticket["fields"],
        files={"file": ("cv.pdf", b"%PDF-1.4 test", "application/pdf")},
        timeout=5,
    )

    assert upload.status_code in (200, 201, 204)
    head = s3.head_object(Bucket=CV_BUCKET, Key=ticket["key"])
    assert head["ContentType"] == "application/pdf"


@pytest.mark.parametrize(
    ("purpose", "content_type", "groups"),
    [
        ("logo", "image/png", "candidate"),
        ("cv", "application/pdf", "employer"),
        ("avatar", "image/png", "employer"),
        ("cv", "application/pdf", ""),
    ],
)
def test_wrong_role_returns_403(client, purpose, content_type, groups):
    response = _post(client, purpose, content_type, groups=groups)

    assert response.status_code == 403
    assert "detail" in response.json()


@pytest.mark.parametrize(
    ("purpose", "content_type"),
    [("cv", "image/png"), ("avatar", "application/pdf")],
)
def test_content_type_must_match_purpose(client, purpose, content_type):
    response = _post(client, purpose, content_type)

    assert response.status_code == 400
    assert list(response.json()) == ["content_type"]


def test_unknown_purpose_or_content_type_returns_400(client):
    response = _post(client, "resume", "text/plain")

    assert response.status_code == 400
    assert set(response.json()) == {"purpose", "content_type"}


def test_missing_identity_returns_401(client):
    response = client.post(
        "/api/applications/uploads", json={"purpose": "cv", "content_type": "application/pdf"}
    )

    assert response.status_code == 401


def test_s3_client_error_returns_503(client):
    class BrokenS3:
        def generate_presigned_post(self, **kwargs):
            raise NoCredentialsError()

    app.dependency_overrides[get_s3_client] = BrokenS3

    response = _post(client, "cv", "application/pdf")

    assert response.status_code == 503
    assert "detail" in response.json()


def test_bucket_not_configured_returns_503(client, monkeypatch):
    monkeypatch.setattr(settings, "cv_bucket_name", "")

    response = _post(client, "cv", "application/pdf")

    assert response.status_code == 503
    assert "detail" in response.json()
