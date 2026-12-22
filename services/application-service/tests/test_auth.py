import uuid

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.auth import ADMIN, CANDIDATE, EMPLOYER, CurrentUserDep, parse_groups, require_group


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("candidate", {"candidate"}),
        ("candidate,employer", {"candidate", "employer"}),
        ("[candidate employer]", {"candidate", "employer"}),
        (" Employer ", {"employer"}),
        ("", set()),
        (None, set()),
    ],
)
def test_parse_groups_accepts_all_formats(raw, expected):
    assert parse_groups(raw) == expected


def _client():
    demo = FastAPI()

    @demo.get("/me")
    async def me(user: CurrentUserDep):
        return {"sub": str(user.sub), "groups": sorted(user.groups)}

    @demo.get("/candidate-only", dependencies=[Depends(require_group(CANDIDATE))])
    async def candidate_only():
        return {"ok": True}

    return TestClient(demo)


def test_reads_identity_from_headers():
    sub = uuid.uuid4()
    response = _client().get("/me", headers={"x-user-sub": str(sub), "x-user-groups": "candidate"})

    assert response.status_code == 200
    assert response.json() == {"sub": str(sub), "groups": ["candidate"]}


@pytest.mark.parametrize("headers", [{}, {"x-user-sub": "not-a-uuid"}, {"x-user-sub": ""}])
def test_missing_or_invalid_sub_returns_401(headers):
    response = _client().get("/me", headers=headers)

    assert response.status_code == 401
    assert "detail" in response.json()


def test_require_group_rejects_other_roles():
    client = _client()
    sub = str(uuid.uuid4())

    assert client.get("/candidate-only", headers={"x-user-sub": sub}).status_code == 403
    response = client.get(
        "/candidate-only", headers={"x-user-sub": sub, "x-user-groups": "employer"}
    )
    assert response.status_code == 403
    ok = client.get("/candidate-only", headers={"x-user-sub": sub, "x-user-groups": "candidate"})
    assert ok.status_code == 200


@pytest.mark.parametrize(
    ("group", "label"),
    [(CANDIDATE, "ứng viên"), (EMPLOYER, "nhà tuyển dụng"), (ADMIN, "quản trị viên")],
)
def test_require_group_allows_only_that_group_and_names_it(group, label):
    demo = FastAPI()

    @demo.get("/only", dependencies=[Depends(require_group(group))])
    async def only():
        return {"ok": True}

    client = TestClient(demo)
    for sent in (CANDIDATE, EMPLOYER, ADMIN):
        response = client.get(
            "/only", headers={"x-user-sub": str(uuid.uuid4()), "x-user-groups": sent}
        )
        if sent == group:
            assert response.status_code == 200
        else:
            assert response.status_code == 403
            assert response.json()["detail"] == f"Chức năng này chỉ dành cho {label}."
