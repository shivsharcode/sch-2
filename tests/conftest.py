from pathlib import Path

import pytest


@pytest.fixture
def sample_html():
    path = (
        Path(__file__).parent
        / "fixtures"
        / "sample_monthwise.html"
    )

    return path.read_text(encoding="utf-8")


@pytest.fixture
def lecture_event():
    return {
        "source_key": "TEST-LECTURE",
        "event_type": "LECTURE",
        "event_date": "2026-12-01",
        "title": "Marketing Management",
        "course_code": "AMM",
        "section": "T2 B",
        "session_number": "14",
        "start_time": "09:30",
        "end_time": "10:45",
        "status": "SCHEDULED",
        "classroom": "",
    }


@pytest.fixture
def exam_event():
    return {
        "source_key": "TEST-EXAM",
        "event_type": "EXAM",
        "event_date": "2026-12-20",
        "title": "ET Exam",
        "course_code": "FOM",
        "section": "T2 B",
        "session_number": "",
        "start_time": "09:30",
        "end_time": "",
        "status": "SCHEDULED",
        "classroom": "",
    }