import boto3
import pytest
from botocore.stub import Stubber

import post_confirmation
import pre_sign_up
import pre_token_generation

POOL_ID = "ap-southeast-1_TEST"
USERNAME = "0b7e5a2c-1111-2222-3333-444455556666"


def sign_up_event(role=None, trigger="PreSignUp_SignUp"):
    attributes = {"email": "a@example.com"}
    if role is not None:
        attributes["custom:role"] = role
    return {
        "triggerSource": trigger,
        "userPoolId": POOL_ID,
        "userName": USERNAME,
        "request": {"userAttributes": attributes},
        "response": {"autoConfirmUser": False, "autoVerifyEmail": False},
    }


# ---------- Pre Sign-up ----------


@pytest.mark.parametrize("role", ["candidate", "employer"])
def test_pre_sign_up_accepts_valid_role(role):
    event = sign_up_event(role)
    result = pre_sign_up.handler(event, None)
    assert result is event
    # Không tự xác nhận: người dùng vẫn phải nhập mã email.
    assert result["response"] == {"autoConfirmUser": False, "autoVerifyEmail": False}


@pytest.mark.parametrize(
    "role", [None, "", "admin", "Candidate", " employer", "candidate,employer"]
)
def test_pre_sign_up_rejects_missing_or_invalid_role(role):
    with pytest.raises(pre_sign_up.InvalidRoleError, match="Vai trò không hợp lệ"):
        pre_sign_up.handler(sign_up_event(role), None)


def test_pre_sign_up_rejects_admin_created_user_without_role():
    with pytest.raises(pre_sign_up.InvalidRoleError):
        pre_sign_up.handler(sign_up_event(None, trigger="PreSignUp_AdminCreateUser"), None)


# ---------- Post-Confirmation ----------


@pytest.fixture
def cognito_stub(monkeypatch):
    client = boto3.client(
        "cognito-idp",
        region_name="ap-southeast-1",
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )
    monkeypatch.setattr(post_confirmation, "_client", client)
    with Stubber(client) as stubber:
        yield stubber
        stubber.assert_no_pending_responses()


@pytest.mark.parametrize("role", ["candidate", "employer"])
def test_post_confirmation_adds_user_to_role_group(cognito_stub, role):
    cognito_stub.add_response(
        "admin_add_user_to_group",
        {},
        {"UserPoolId": POOL_ID, "Username": USERNAME, "GroupName": role},
    )
    event = sign_up_event(role, trigger="PostConfirmation_ConfirmSignUp")
    assert post_confirmation.handler(event, None) is event


def test_post_confirmation_is_idempotent(cognito_stub):
    # Cognito gọi lại trigger (retry) thì AdminAddUserToGroup vẫn thành công, không lỗi.
    expected = {"UserPoolId": POOL_ID, "Username": USERNAME, "GroupName": "employer"}
    cognito_stub.add_response("admin_add_user_to_group", {}, expected)
    cognito_stub.add_response("admin_add_user_to_group", {}, expected)
    event = sign_up_event("employer", trigger="PostConfirmation_ConfirmSignUp")
    post_confirmation.handler(event, None)
    post_confirmation.handler(event, None)


def test_post_confirmation_ignores_forgot_password(cognito_stub):
    # Stubber không có response nào: nếu handler gọi API thì test lỗi.
    event = sign_up_event("candidate", trigger="PostConfirmation_ConfirmForgotPassword")
    assert post_confirmation.handler(event, None) is event


@pytest.mark.parametrize("role", [None, "admin"])
def test_post_confirmation_rejects_invalid_role(cognito_stub, role):
    with pytest.raises(ValueError):
        post_confirmation.handler(
            sign_up_event(role, trigger="PostConfirmation_ConfirmSignUp"), None
        )


def test_post_confirmation_propagates_aws_error(cognito_stub):
    cognito_stub.add_client_error(
        "admin_add_user_to_group", service_error_code="ResourceNotFoundException"
    )
    event = sign_up_event("candidate", trigger="PostConfirmation_ConfirmSignUp")
    with pytest.raises(Exception, match="ResourceNotFoundException"):
        post_confirmation.handler(event, None)


# ---------- Pre Token Generation ----------


def token_event(groups, trigger="TokenGeneration_Authentication"):
    return {
        "triggerSource": trigger,
        "userPoolId": POOL_ID,
        "userName": USERNAME,
        "request": {
            "userAttributes": {"email": "a@example.com", "custom:role": "candidate"},
            "groupConfiguration": {
                "groupsToOverride": groups,
                "iamRolesToOverride": [],
                "preferredRole": None,
            },
        },
        "response": {"claimsOverrideDetails": None},
    }


@pytest.mark.parametrize(
    ("groups", "claim"),
    [(["candidate"], "candidate"), (["employer", "candidate"], "candidate,employer")],
)
def test_pre_token_adds_groups_claim(groups, claim):
    result = pre_token_generation.handler(token_event(groups), None)
    assert result["response"]["claimsOverrideDetails"] == {
        "claimsToAddOrOverride": {"groups": claim}
    }
    # Claim mới không có dấu hai chấm để API Gateway map được vào header.
    assert ":" not in next(
        iter(result["response"]["claimsOverrideDetails"]["claimsToAddOrOverride"])
    )


def test_pre_token_refresh_token_also_has_groups_claim():
    # Token cấp lại bằng refresh token cũng phải có claim, nếu không x-user-groups mất sau 15 phút.
    result = pre_token_generation.handler(
        token_event(["employer"], trigger="TokenGeneration_RefreshTokens"), None
    )
    assert result["response"]["claimsOverrideDetails"] == {
        "claimsToAddOrOverride": {"groups": "employer"}
    }


@pytest.mark.parametrize("groups", [[], None])
def test_pre_token_without_groups_sets_none(groups):
    # Luôn có claim để API Gateway luôn ghi đè x-user-groups client tự gửi.
    result = pre_token_generation.handler(token_event(groups), None)
    assert result["response"]["claimsOverrideDetails"] == {
        "claimsToAddOrOverride": {"groups": "none"}
    }
