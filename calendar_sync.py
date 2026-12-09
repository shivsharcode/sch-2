"""Idempotently sync a parsed IIM schedule CSV to a dedicated Google Calendar.

Usage:
    python calendar_sync.py output/2026-12_schedule.csv --dry-run
    python calendar_sync.py output/2026-12_schedule.csv --apply

OAuth client credentials are read from client_secret.json (downloaded from
Google Cloud Console). The OAuth token and local event mapping are private.
"""
from __future__ import annotations

import argparse
import csv
import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo


BASE_DIR = Path(__file__).resolve().parent
TOKEN_FILE = BASE_DIR / ".session" / "google_token.json"
DB_FILE = BASE_DIR / "data" / "calendar_sync.sqlite3"
CLIENT_SECRET_FILE = BASE_DIR / "client_secret.json"
CALENDAR_NAME = "IIM Amritsar – Academic Schedule"
TIME_ZONE = "Asia/Kolkata"
SCOPES = ["https://www.googleapis.com/auth/calendar"]


def stable_identity(event: dict[str, str]) -> str:
    """Identity remains stable if a class is moved to another date/time."""
    event_type = (event.get("event_type") or "").upper()
    code = (event.get("course_code") or "").strip()
    section = (event.get("section") or "").strip()
    session = (event.get("session_number") or "").strip()

    if event_type == "LECTURE" and session:
        return f"LECTURE|{code}|{section}|S{session}"
    if event_type == "EXAM":
        # Exams have no session number; include date and start time so
        # multiple exams for the same course/section/title remain distinct.
        return "|".join([
            "EXAM", code, section,
            (event.get("title") or "").strip(),
            event.get("event_date", ""),
            event.get("start_time", ""),
        ])

    # Fallback where the source has no session number: date/time are needed
    # to distinguish otherwise identical events.
    return "|".join([
        event_type, code, section,
        event.get("event_date", ""), event.get("start_time", ""),
        (event.get("title") or "").strip(),
    ])


def load_events(csv_path: Path) -> list[dict[str, str]]:
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    required = {"event_type", "event_date", "title", "course_code", "start_time", "status"}
    if not rows:
        raise ValueError(f"No schedule rows found in {csv_path}")
    missing = required - set(rows[0])
    if missing:
        raise ValueError(f"CSV is missing required columns: {', '.join(sorted(missing))}")
    return rows


def build_google_event(event: dict[str, str]) -> dict[str, Any]:
    start_dt = datetime.strptime(
        f"{event['event_date']} {event['start_time']}", "%Y-%m-%d %H:%M"
    ).replace(tzinfo=ZoneInfo(TIME_ZONE))

    event_type = event["event_type"].upper()
    title = (event.get("title") or event.get("course_code") or "Academic event").strip()
    if event_type == "EXAM":
            title = f"ET-{event.get('course_code')}".strip()
    # title = (event.get("course_code") or "Academic event").strip()
    summary = title if event_type == "EXAM" else f"{title} — {event.get('course_code', '').strip()}"
 
        
    description_parts = [
        "Source: IIM Amritsar Scheduler (Month-wise calendar)",
        f"Type: {event_type}",
        f"Course/code: {event.get('course_code', '')}",
        f"Section: {event.get('section') or 'Not specified'}",
    ]
    if event.get("session_number"):
        description_parts.append(f"Session: S{event['session_number']}")
    if event.get("classroom"):
        description_parts.append(f"Classroom: {event['classroom']}")

    payload: dict[str, Any] = {
        "summary": summary,
        "description": "\n".join(description_parts),
        "start": {"dateTime": start_dt.isoformat(), "timeZone": TIME_ZONE},
        "extendedProperties": {"private": {"iimSourceKey": stable_identity(event)}},
    }

    if event_type == "EXAM":
        # Google Calendar's Events resource requires an end value even when
        # the source does not specify one. A sixty-minute technical placeholder
        # is paired with endTimeUnspecified=true and explicitly documented.
        payload["end"] = {
            "dateTime": (start_dt + timedelta(minutes=60)).isoformat(),
            "timeZone": TIME_ZONE,
        }
        payload["description"] += (
            "\nEnd time: Not specified by the scheduler. "
            "A default duration of 60 minutes has been assumed "
            "for calendar display purposes. "
            "Please verify the actual examination duration."
        )
    else:
        end_text = (event.get("end_time") or "").strip()
        if not end_text:
            raise ValueError(f"Lecture has no end_time: {event}")
        end_dt = datetime.strptime(
            f"{event['event_date']} {end_text}", "%Y-%m-%d %H:%M"
        ).replace(tzinfo=ZoneInfo(TIME_ZONE))
        payload["end"] = {"dateTime": end_dt.isoformat(), "timeZone": TIME_ZONE}

    return payload


def get_credentials():
    try:
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        from google_auth_oauthlib.flow import InstalledAppFlow
    except ImportError as exc:
        raise RuntimeError(
            "Google Calendar packages are not installed. Run: python -m pip install -r requirements.txt"
        ) from exc

    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    creds = None
    if TOKEN_FILE.exists():
        creds = Credentials.from_authorized_user_file(str(TOKEN_FILE), SCOPES)
    if creds and creds.expired and creds.refresh_token:
        creds.refresh(Request())
    if not creds or not creds.valid:
        if not CLIENT_SECRET_FILE.exists():
            raise FileNotFoundError(
                f"Missing {CLIENT_SECRET_FILE.name}. Download an OAuth Desktop app "
                "client JSON from Google Cloud Console and place it in the project root."
            )
        flow = InstalledAppFlow.from_client_secrets_file(str(CLIENT_SECRET_FILE), SCOPES)
        creds = flow.run_local_server(port=0, access_type="offline", prompt="consent")
        TOKEN_FILE.write_text(creds.to_json(), encoding="utf-8")
    return creds


def get_or_create_calendar(service) -> str:
    page_token = None
    while True:
        result = service.calendarList().list(pageToken=page_token).execute()
        for calendar in result.get("items", []):
            if calendar.get("summary") == CALENDAR_NAME:
                return calendar["id"]
        page_token = result.get("nextPageToken")
        if not page_token:
            break
    created = service.calendars().insert(body={
        "summary": CALENDAR_NAME,
        "timeZone": TIME_ZONE,
        "description": "Automatically synchronized academic schedule from IIM Amritsar Scheduler.",
    }).execute()
    return created["id"]


def init_db() -> sqlite3.Connection:
    DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_FILE)
    conn.execute("""CREATE TABLE IF NOT EXISTS event_map (
        identity_key TEXT PRIMARY KEY,
        google_event_id TEXT NOT NULL,
        last_payload_json TEXT NOT NULL,
        last_seen_run TEXT NOT NULL
    )""")
    conn.commit()
    return conn


def sync_events(events: list[dict[str, str]], apply: bool = False) -> dict[str, int]:
    """Preview or apply changes. Only events in the supplied CSV are touched."""
    actions = {"create": 0, "update": 0, "delete": 0, "unchanged": 0, "skipped_cancelled": 0}
    active = [e for e in events if (e.get("status") or "").upper() != "CANCELLED"]
    cancelled = [e for e in events if (e.get("status") or "").upper() == "CANCELLED"]

    # previous one
    # if not apply:
    #     # Dry-run classification against local mapping only; no Google calls.
    #     with init_db() as conn:
    #         known = {row[0]: row[1] for row in conn.execute("SELECT identity_key, google_event_id FROM event_map")}
    #     for event in active:
    #         key = stable_identity(event)
    #         actions["update" if key in known else "create"] += 1
    #     for event in cancelled:
    #         actions["delete" if stable_identity(event) in known else "skipped_cancelled"] += 1
    #     return actions
    #updated one
    if not apply:
        # Compare the new payload with the last synchronized payload.
        # No Google Calendar API calls are made.

        with init_db() as conn:
            known = {
                row[0]: json.loads(row[1])
                for row in conn.execute(
                    """
                    SELECT identity_key, last_payload_json
                    FROM event_map
                    """
                )
            }

        for event in active:
            key = stable_identity(event)
            payload = build_google_event(event)

            if key not in known:
                actions["create"] += 1

            elif known[key] == payload:
                actions["unchanged"] += 1

            else:
                actions["update"] += 1

        for event in cancelled:
            key = stable_identity(event)

            if key in known:
                actions["delete"] += 1

            else:
                actions["skipped_cancelled"] += 1

        return actions
    try:
        from googleapiclient.discovery import build
        from googleapiclient.errors import HttpError
    except ImportError as exc:
        raise RuntimeError(
            "Google Calendar packages are not installed. Run: python -m pip install -r requirements.txt"
        ) from exc

    service = build("calendar", "v3", credentials=get_credentials(), cache_discovery=False)
    calendar_id = get_or_create_calendar(service)
    run_id = datetime.now().astimezone().isoformat()

    with init_db() as conn:
        for event in active:
            key = stable_identity(event)
            payload = build_google_event(event)
            row = conn.execute(
                "SELECT google_event_id, last_payload_json FROM event_map WHERE identity_key=?",
                (key,),
            ).fetchone()

            if row:
                event_id, old_json = row
                if json.loads(old_json) == payload:
                    actions["unchanged"] += 1
                    conn.execute(
                        "UPDATE event_map SET last_seen_run=? WHERE identity_key=?",
                        (run_id, key),
                    )
                    conn.commit()
                    continue
                try:
                    service.events().update(
                        calendarId=calendar_id, eventId=event_id, body=payload
                    ).execute()
                except HttpError as exc:
                    detail = exc.content.decode("utf-8", errors="replace")
                    raise RuntimeError(
                        f"Google Calendar rejected an update for {key} "
                        f"({event.get('title')} on {event.get('event_date')} "
                        f"at {event.get('start_time')}). API response: {detail}"
                    ) from exc
                actions["update"] += 1
            else:
                # Recover events created by a previous interrupted run before
                # inserting. This prevents duplicates if Google accepted an
                # insert but the local SQLite transaction did not complete.
                existing_result = service.events().list(
                    calendarId=calendar_id,
                    privateExtendedProperty=f"iimSourceKey={key}",
                    showDeleted=False,
                    maxResults=5,
                ).execute()
                existing = existing_result.get("items", [])

                if existing:
                    event_id = existing[0]["id"]
                    existing_payload = {
                        "summary": existing[0].get("summary"),
                        "description": existing[0].get("description"),
                        "start": existing[0].get("start"),
                        "end": existing[0].get("end"),
                        "endTimeUnspecified": existing[0].get("endTimeUnspecified", False),
                        "extendedProperties": existing[0].get("extendedProperties"),
                    }
                    # A recovered event already exists in Google. Update it
                    # to the latest source payload rather than inserting again.
                    try:
                        service.events().update(
                            calendarId=calendar_id, eventId=event_id, body=payload
                        ).execute()
                    except HttpError as exc:
                        detail = exc.content.decode("utf-8", errors="replace")
                        raise RuntimeError(
                            f"Google Calendar rejected a recovered-event update "
                            f"for {key}. API response: {detail}"
                        ) from exc
                    actions["update"] += 1
                else:
                    try:
                        created = service.events().insert(
                            calendarId=calendar_id, body=payload
                        ).execute()
                    except HttpError as exc:
                        detail = exc.content.decode("utf-8", errors="replace")
                        raise RuntimeError(
                            f"Google Calendar rejected an insert for {key} "
                            f"({event.get('title')} on {event.get('event_date')} "
                            f"at {event.get('start_time')}, type={event.get('event_type')}). "
                            f"Payload: {json.dumps(payload, ensure_ascii=False)}. "
                            f"API response: {detail}"
                        ) from exc
                    event_id = created["id"]
                    actions["create"] += 1

            conn.execute(
                """INSERT INTO event_map(identity_key, google_event_id, last_payload_json, last_seen_run)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(identity_key) DO UPDATE SET
                     google_event_id=excluded.google_event_id,
                     last_payload_json=excluded.last_payload_json,
                     last_seen_run=excluded.last_seen_run""",
                (key, event_id, json.dumps(payload, sort_keys=True), run_id),
            )
            # Commit after each successful remote operation. If a later event
            # fails, mappings for already-created Google events remain saved.
            conn.commit()

        for event in cancelled:
            key = stable_identity(event)
            row = conn.execute(
                "SELECT google_event_id FROM event_map WHERE identity_key=?", (key,)
            ).fetchone()
            if not row:
                actions["skipped_cancelled"] += 1
                continue
            try:
                service.events().delete(calendarId=calendar_id, eventId=row[0]).execute()
            except HttpError as exc:
                if exc.resp.status != 404:
                    raise
            conn.execute("DELETE FROM event_map WHERE identity_key=?", (key,))
            actions["delete"] += 1
        conn.commit()

    return actions


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync IIM schedule CSV to Google Calendar")
    parser.add_argument("csv_file", type=Path, help="Schedule CSV produced by fetch_month.py")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Preview changes; do not contact Google")
    mode.add_argument("--apply", action="store_true", help="Apply changes to Google Calendar")
    args = parser.parse_args()

    events = load_events(args.csv_file)
    counts = sync_events(events, apply=args.apply)
    print("\nGoogle Calendar sync summary")
    for action, count in counts.items():
        print(f"{action.capitalize():18} {count}")
    if args.dry_run:
        print("\nDry run only. No Google Calendar events were changed.")
    else:
        print(f"\nCalendar: {CALENDAR_NAME}")


if __name__ == "__main__":
    main()
