from datetime import UTC, datetime, timedelta, timezone

from app.events import format_occurred_at


def test_occurred_at_is_utc_with_z_suffix():
    vietnam = timezone(timedelta(hours=7))
    moment = datetime(2026, 11, 19, 15, 30, 0, 123456, tzinfo=vietnam)

    assert format_occurred_at(moment) == "2026-11-19T08:30:00Z"


def test_naive_datetime_is_treated_as_utc():
    assert format_occurred_at(datetime(2026, 11, 19, 8, 30)) == "2026-11-19T08:30:00Z"
    assert format_occurred_at(datetime(2026, 11, 19, 8, 30, tzinfo=UTC)) == "2026-11-19T08:30:00Z"
