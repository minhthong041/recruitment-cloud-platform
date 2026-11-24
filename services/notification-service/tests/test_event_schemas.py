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
def test_schema_rejects_non_utc_timestamp(path):
    schema = _load(path)
    event = copy.deepcopy(schema["examples"][0])
    event["occurred_at"] = "2026-11-19T15:30:00+07:00"
    assert not _validator(schema).is_valid(event)
