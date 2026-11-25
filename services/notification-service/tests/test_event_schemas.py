"""Kiểm tra JSON Schema sự kiện SQS trong docs/events/ hợp lệ và khớp với Lambda sqs_consumer."""

import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker

from sqs_consumer import SUPPORTED_EVENTS

EVENTS_DIR = Path(__file__).resolve().parents[3] / "docs" / "events"
SCHEMA_FILES = sorted(EVENTS_DIR.glob("*.schema.json"))


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def _validator(schema):
    return Draft202012Validator(schema, format_checker=FormatChecker())


def test_every_supported_event_has_a_schema():
    titles = {_load(path)["title"] for path in SCHEMA_FILES}
    assert titles == SUPPORTED_EVENTS


@pytest.mark.parametrize("path", SCHEMA_FILES, ids=lambda p: p.name)
def test_schema_is_valid_and_examples_match(path):
    schema = _load(path)
    Draft202012Validator.check_schema(schema)
    assert schema["examples"], "Mỗi schema cần ít nhất một ví dụ"
    for example in schema["examples"]:
        _validator(schema).validate(example)


@pytest.mark.parametrize("path", SCHEMA_FILES, ids=lambda p: p.name)
def test_schema_rejects_missing_recipient(path):
    schema = _load(path)
    event = copy.deepcopy(schema["examples"][0])
    del event["data"]["recipient_id"]
    assert not _validator(schema).is_valid(event)


@pytest.mark.parametrize("path", SCHEMA_FILES, ids=lambda p: p.name)
@pytest.mark.parametrize(
    "occurred_at",
    [
        "2026-11-19T15:30:00+07:00",  # không phải UTC
        "2026-11-19T08:30:00+00:00",  # UTC nhưng không kết thúc bằng Z (datetime.isoformat())
        "abcZ",
        "2026-13-45T99:99:99Z",
    ],
)
def test_schema_rejects_bad_timestamp(path, occurred_at):
    schema = _load(path)
    event = copy.deepcopy(schema["examples"][0])
    event["occurred_at"] = occurred_at
    assert not _validator(schema).is_valid(event)


def test_date_time_format_is_really_checked():
    """Không có rfc3339-validator thì jsonschema bỏ qua format date-time mà không báo gì."""
    assert "date-time" in FormatChecker().checkers
