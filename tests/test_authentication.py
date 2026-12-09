from unittest.mock import Mock
from urllib.parse import urlparse, parse_qs

import pytest

from fetch_month import extract_student_id
from authentication import fetch_monthwise_html


def test_extract_student_id():

    html = """
    <script>
        var STU_Id = 1234;
    </script>
    """

    assert extract_student_id(html) == 1234


def test_extract_different_student_id():

    html = """
    <script>
        var STU_Id = 5678;
    </script>
    """

    assert extract_student_id(html) == 5678


def test_missing_student_id():

    html = "<html>No student ID</html>"

    with pytest.raises(RuntimeError):
        extract_student_id(html)


def test_monthwise_endpoint():

    page = Mock()

    response = Mock()
    response.ok = True
    response.text.return_value = (
        '<div class="cnt-month"></div>'
    )

    page.request.post.return_value = response

    html = fetch_monthwise_html(
        page,
        "2026-12-01",
        student_id="1234"
    )

    page.request.post.assert_called_once()

    url = page.request.post.call_args.args[0]

    parsed_url = urlparse(url)
    params = parse_qs(parsed_url.query)

    assert parsed_url.path == "/Home/MyCalendarMonthwise"
    assert params["STU_Id"] == ["1234"]
    assert params["INS_Id"] == ["0"]
    assert params["AAS_Id"] == ["0"]
    assert params["date"] == ["Tue Dec 01 2026"]

    assert "cnt-month" in html


def test_invalid_scheduler_response():

    page = Mock()

    response = Mock()
    response.ok = True
    response.text.return_value = "<html>Login page</html>"

    page.request.post.return_value = response

    with pytest.raises(RuntimeError):
        fetch_monthwise_html(
            page,
            "2026-12-01",
            student_id="1234"
        )