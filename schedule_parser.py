"""Parse IIM Amritsar Scheduler's Month-wise HTML response.

Only the Month-wise endpoint is used. Lecture duration is fixed at 75 minutes.
Exam end times are intentionally left unspecified.
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timedelta
from typing import Optional

from bs4 import BeautifulSoup, Tag

TIME_RE = re.compile(r"^(\d{1,2}:\d{2})")
EXAM_RE = re.compile(r"^(\d{1,2}:\d{2})\s*(.*?)\s*-\s*([A-Za-z0-9]+)\s*$")
SESSION_RE = re.compile(r"\bS\s*(\d+)\b", re.I)

@dataclass
class ScheduleEvent:
    source_key: str
    event_type: str                 # LECTURE or EXAM
    event_date: str                 # YYYY-MM-DD
    title: str
    course_code: str
    section: Optional[str]
    session_number: Optional[str]
    start_time: str                 # HH:MM
    end_time: Optional[str]         # None for exams
    status: str                     # SCHEDULED or CANCELLED
    classroom: Optional[str] = None # Month-wise response does not expose this

    def to_dict(self):
        return asdict(self)


def _parse_date_label(label: str, reference_date: date) -> Optional[date]:
    """Parse explicit labels such as 'Dec 1'; numeric labels are anchored later."""
    label = " ".join(label.split())
    try:
        parsed = datetime.strptime(label, "%b %d").date()
        year = reference_date.year
        candidate = date(year, parsed.month, parsed.day)
        # Handle a calendar response crossing a year boundary.
        if candidate - reference_date > timedelta(days=180):
            candidate = candidate.replace(year=year - 1)
        elif reference_date - candidate > timedelta(days=180):
            candidate = candidate.replace(year=year + 1)
        return candidate
    except ValueError:
        return None


def _course_parts(course_el: Tag) -> tuple[Optional[str], Optional[str], Optional[str]]:
    session_el = course_el.select_one("span")
    session_number = None
    if session_el:
        match = SESSION_RE.search(session_el.get_text(" ", strip=True))
        if match:
            session_number = match.group(1)

    # get_text() includes the nested session span; remove it to parse section/code.
    clone = BeautifulSoup(str(course_el), "html.parser").select_one(".course")
    for nested in clone.select("span"):
        nested.decompose()
    text = " ".join(clone.get_text(" ", strip=True).split())
    match = re.search(r"([A-Za-z0-9]+(?:\s+[A-Za-z0-9]+)?)\s*-\s*([A-Za-z0-9]+)\s*$", text)
    if not match:
        return None, None, session_number
    return match.group(1).strip(), match.group(2).strip(), session_number


def _parse_exam(block: Tag, event_date: date, section_hint: Optional[str]) -> Optional[ScheduleEvent]:
    # Remove the decorative 'exam' label before reading the remaining text.
    clone = BeautifulSoup(str(block), "html.parser").select_one("div.smallfont")
    for decorative in clone.select(".blink"):
        decorative.decompose()
    text = " ".join(clone.get_text(" ", strip=True).split())
    match = EXAM_RE.match(text)
    if not match:
        return None
    start, section_text, code = match.groups()
    section = section_text.strip() or section_hint
    title = block.get("title") or f"{code} Examination"
    key = f"EXAM|{event_date.isoformat()}|{start}|{section or ''}|{code}"
    return ScheduleEvent(key, "EXAM", event_date.isoformat(), title, code, section,
                         None, start, None, "SCHEDULED", None)


def parse_monthwise_html(html: str, reference_date: date | str) -> list[ScheduleEvent]:
    """Return lecture and exam records for the requested month only.

    `reference_date` is the date sent to MyCalendarMonthwise. The calendar
    grid is anchored to day 1 of the requested month; `.todayM` is not used
    because it marks the portal's current date and may differ from the request.
    """
    if isinstance(reference_date, str):
        reference_date = date.fromisoformat(reference_date)
    soup = BeautifulSoup(html, "html.parser")
    cells = soup.select(".cnt-month")
    if not cells:
        raise ValueError("No .cnt-month calendar cells found; response format may have changed.")

    # `.todayM` marks the portal's actual current day, not necessarily the
    # date requested in the Month-wise URL. Using it as the reference anchor
    # can shift every event by one day.
    #
    # Anchor the grid to day 1 of the requested month instead. The calendar
    # cells are in chronological order, so adjacent cells can be mapped by
    # their position relative to that first-day cell.
    first_day_index = None
    for i, cell in enumerate(cells):
        label_el = cell.select_one(".date")
        if not label_el:
            continue

        label = " ".join(label_el.get_text(" ", strip=True).split())

        # Handle an explicit label such as "Dec 1", if present.
        if _parse_date_label(label, reference_date) == date(
            reference_date.year, reference_date.month, 1
        ):
            first_day_index = i
            break

        # The live page commonly displays only the numeric day label.
        numbers = re.findall(r"\\d{1,2}", label)
        if numbers and int(numbers[-1]) == 1:
            first_day_index = i
            break

    if first_day_index is None:
        raise ValueError(
            "Could not locate day 1 in the Month-wise calendar. "
            "Inspect the .date labels in the saved HTML response."
        )

    month_start = date(reference_date.year, reference_date.month, 1)

    events: list[ScheduleEvent] = []
    for index, cell in enumerate(cells):
        event_date = month_start + timedelta(days=index - first_day_index)
        if event_date.month != reference_date.month:
            continue
        for block in cell.select(".cnt-month-cell > div"):
            if "smallfont" in block.get("class", []):
                event = _parse_exam(block, event_date, None)
                if event:
                    events.append(event)
                continue

            time_el = block.select_one(".time")
            course_el = block.select_one(".course")
            if not time_el or not course_el:
                continue
            start = time_el.get_text(" ", strip=True)
            if not TIME_RE.match(start):
                continue
            section, code, session_number = _course_parts(course_el)
            if not code:
                continue
            title = block.get("title") or code
            start_dt = datetime.combine(event_date, datetime.strptime(start, "%H:%M").time())
            end = (start_dt + timedelta(minutes=75)).strftime("%H:%M")
            status = "CANCELLED" if "cancelled" in block.get("class", []) else "SCHEDULED"
            key = f"LECTURE|{event_date.isoformat()}|{start}|{section or ''}|{code}|{session_number or ''}"
            events.append(ScheduleEvent(key, "LECTURE", event_date.isoformat(), title,
                                        code, section, session_number, start, end, status, None))
    return sorted(events, key=lambda e: (e.event_date, e.start_time, e.event_type, e.course_code))
