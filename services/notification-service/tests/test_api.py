import json

from api import lambda_handler


def test_list_notifications_returns_empty_list():
    response = lambda_handler({}, None)
    assert response["statusCode"] == 200
    assert json.loads(response["body"]) == {"items": []}
