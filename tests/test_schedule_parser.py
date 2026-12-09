from datetime import date

import pytest

from schedule_parser import parse_monthwise_html


def test_total_records(sample_html):

    events = parse_monthwise_html(
        sample_html,
        date(2026, 12, 1)
    )

    assert len(events) == 3


def test_lecture_extraction(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    lecture = next(
        event for event in events
        if event.course_code == "AMM"
    )

    assert lecture.event_type == "LECTURE"
    assert lecture.title == "Marketing Management"
    assert lecture.section == "T2 B"
    assert lecture.session_number == "14"
    assert lecture.event_date == "2026-12-01"
    assert lecture.start_time == "09:30"
    assert lecture.end_time == "10:45"
    assert lecture.status == "SCHEDULED"


def test_cancelled_lecture(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    cancelled = next(
        event for event in events
        if event.course_code == "OM"
    )

    assert cancelled.status == "CANCELLED"
    assert cancelled.event_date == "2026-12-02"


def test_exam_extraction(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    exam = next(
        event for event in events
        if event.event_type == "EXAM"
    )

    assert exam.course_code == "FOM"
    assert exam.start_time == "09:30"
    assert exam.event_date == "2026-12-03"
    assert exam.end_time is None


def test_month_boundary(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    assert all(
        event.event_date.startswith("2026-12")
        for event in events
    )


def test_today_marker_does_not_shift_dates(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    assert events[0].event_date == "2026-12-01"
    assert events[1].event_date == "2026-12-02"
    assert events[2].event_date == "2026-12-03"


def test_classroom_not_invented(sample_html):

    events = parse_monthwise_html(
        sample_html,
        "2026-12-01"
    )

    assert all(
        event.classroom is None
        for event in events
    )


def test_invalid_html():

    with pytest.raises(ValueError):
        parse_monthwise_html(
            "<html>Invalid response</html>",
            "2026-12-01"
        )


def test_missing_day_one():

    html = """
    <div class="cnt-month">
        <div class="date">Dec 5</div>
    </div>
    """

    with pytest.raises(ValueError):
        parse_monthwise_html(
            html,
            "2026-12-01"
        )