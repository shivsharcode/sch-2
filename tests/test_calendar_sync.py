import json
from datetime import datetime, timedelta

import pytest

import calendar_sync
from calendar_sync import (
    stable_identity,
    build_google_event,
    init_db,
    sync_events,
)


@pytest.fixture
def isolated_db(tmp_path, monkeypatch):

    db_path = tmp_path / "test_calendar.sqlite3"

    monkeypatch.setattr(
        calendar_sync,
        "DB_FILE",
        db_path
    )

    return db_path


def save_mapping(event):

    key = stable_identity(event)
    payload = build_google_event(event)

    with init_db() as conn:

        conn.execute(
            """
            INSERT INTO event_map (
                identity_key,
                google_event_id,
                last_payload_json,
                last_seen_run
            )
            VALUES (?, ?, ?, ?)
            """,
            (
                key,
                "fake-google-event-id",
                json.dumps(payload),
                "test-run",
            )
        )

        conn.commit()


def test_lecture_duration(lecture_event):

    payload = build_google_event(lecture_event)

    start = datetime.fromisoformat(
        payload["start"]["dateTime"]
    )

    end = datetime.fromisoformat(
        payload["end"]["dateTime"]
    )

    assert end - start == timedelta(minutes=75)


def test_exam_duration(exam_event):

    payload = build_google_event(exam_event)

    start = datetime.fromisoformat(
        payload["start"]["dateTime"]
    )

    end = datetime.fromisoformat(
        payload["end"]["dateTime"]
    )

    assert end - start == timedelta(minutes=60)


def test_timezone(lecture_event):

    payload = build_google_event(lecture_event)

    assert payload["start"]["timeZone"] == "Asia/Kolkata"
    assert payload["end"]["timeZone"] == "Asia/Kolkata"


def test_stable_lecture_identity(lecture_event):

    original_key = stable_identity(lecture_event)

    rescheduled = lecture_event.copy()

    rescheduled["event_date"] = "2026-12-05"
    rescheduled["start_time"] = "14:00"
    rescheduled["end_time"] = "15:15"

    assert stable_identity(rescheduled) == original_key


def test_different_sessions_have_different_keys(lecture_event):

    second_lecture = lecture_event.copy()
    second_lecture["session_number"] = "15"

    assert (
        stable_identity(lecture_event)
        != stable_identity(second_lecture)
    )


def test_new_event(isolated_db, lecture_event):

    result = sync_events(
        [lecture_event],
        apply=False
    )

    assert result["create"] == 1
    assert result["update"] == 0
    assert result["unchanged"] == 0


def test_unchanged_event(isolated_db, lecture_event):

    save_mapping(lecture_event)

    result = sync_events(
        [lecture_event],
        apply=False
    )

    assert result["unchanged"] == 1
    assert result["create"] == 0
    assert result["update"] == 0


def test_rescheduled_event(isolated_db, lecture_event):

    save_mapping(lecture_event)

    rescheduled = lecture_event.copy()

    rescheduled["event_date"] = "2026-12-05"
    rescheduled["start_time"] = "14:00"
    rescheduled["end_time"] = "15:15"

    result = sync_events(
        [rescheduled],
        apply=False
    )

    assert result["update"] == 1
    assert result["create"] == 0


def test_cancelled_existing_event(
    isolated_db,
    lecture_event
):

    save_mapping(lecture_event)

    cancelled = lecture_event.copy()
    cancelled["status"] = "CANCELLED"

    result = sync_events(
        [cancelled],
        apply=False
    )

    assert result["delete"] == 1


def test_cancelled_new_event(
    isolated_db,
    lecture_event
):

    cancelled = lecture_event.copy()
    cancelled["status"] = "CANCELLED"

    result = sync_events(
        [cancelled],
        apply=False
    )

    assert result["skipped_cancelled"] == 1
    assert result["create"] == 0


def test_repeated_preview(isolated_db, lecture_event):

    save_mapping(lecture_event)

    first = sync_events(
        [lecture_event],
        apply=False
    )

    second = sync_events(
        [lecture_event],
        apply=False
    )

    assert first == second
    assert second["unchanged"] == 1
    assert second["create"] == 0