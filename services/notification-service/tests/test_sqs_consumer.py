import json

from sqs_consumer import lambda_handler


def _record(message_id, body):
    return {"messageId": message_id, "body": json.dumps(body)}


def test_valid_event_is_processed():
    event = {
        "Records": [
            _record("1", {"event_type": "ApplicationSubmitted", "data": {"application_id": "a1"}})
        ]
    }
    assert lambda_handler(event, None) == {"batchItemFailures": []}


def test_invalid_event_is_reported_as_failure():
    event = {
        "Records": [
            _record("1", {"event_type": "ApplicationStatusChanged"}),
            _record("2", {"event_type": "Unknown"}),
        ]
    }
    assert lambda_handler(event, None) == {"batchItemFailures": [{"itemIdentifier": "2"}]}
