"""Interactive Playwright login for the IIM Amritsar Scheduler.

Credentials are read from environment variables and are never hard-coded.
The browser is visible so the user can complete any institution-side
verification (for example CAPTCHA or MFA) themselves.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from playwright.sync_api import BrowserContext, Page, Playwright, TimeoutError as PlaywrightTimeoutError, sync_playwright

BASE_URL = "https://scheduler.iimamritsar.ac.in"
LOGIN_URL = f"{BASE_URL}/User/Login"
DASHBOARD_URL_PART = "/Home/STU_Dashboard"
STATE_DIR = Path(".session")
STATE_FILE = STATE_DIR / "scheduler_state.json"


def _credentials() -> tuple[str, str]:
    load_dotenv()
    email = os.getenv("SCHEDULER_EMAIL", "").strip()
    password = os.getenv("SCHEDULER_PASSWORD", "")
    if not email or not password:
        raise RuntimeError(
            "Set SCHEDULER_EMAIL and SCHEDULER_PASSWORD in your local .env file."
        )
    return email, password


def login(page: Page, email: str, password: str, timeout_ms: int = 45_000) -> None:
    """Log in through the site's real HTML form; do not bypass verification."""
    page.goto(LOGIN_URL, wait_until="domcontentloaded")
    page.locator("#Email").fill(email)
    page.locator("#Password").fill(password)
    page.locator('#loginForm input[type="submit"]').click()

    try:
        page.wait_for_url(f"**{DASHBOARD_URL_PART}**", timeout=timeout_ms)
    except PlaywrightTimeoutError:
        # Allow a human to complete any challenge or inspect a login error.
        print("Login has not reached the dashboard yet.")
        print("If the portal shows a verification challenge, complete it in the browser.")
        print("Waiting up to 2 minutes for the dashboard...")
        page.wait_for_url(f"**{DASHBOARD_URL_PART}**", timeout=120_000)


def authenticated_context(playwright: Optional[Playwright] = None) -> tuple[Playwright, BrowserContext, Page]:
    """Create a visible browser context, reusing saved state when still valid.

    Caller owns and must close the returned Playwright instance.
    """
    email, password = _credentials()
    pw = playwright or sync_playwright().start()
    browser = pw.chromium.launch(headless=False)
    context = browser.new_context(storage_state=str(STATE_FILE) if STATE_FILE.exists() else None)
    page = context.new_page()

    # A stored session may already be valid. Verify it by opening the dashboard.
    if STATE_FILE.exists():
        page.goto(f"{BASE_URL}{DASHBOARD_URL_PART}", wait_until="domcontentloaded")
        if DASHBOARD_URL_PART not in page.url:
            login(page, email, password)
    else:
        login(page, email, password)

    STATE_DIR.mkdir(parents=True, exist_ok=True)
    context.storage_state(path=str(STATE_FILE))
    return pw, context, page


def fetch_monthwise_html(
    page: Page,
    reference_date: str,
    institution_id: str = "0",
    student_id: Optional[str] = None,
    academic_session_id: str = "0",
) -> str:
    """Fetch Month-wise calendar HTML using the portal's POST request."""

    # if not student_id:
    #     student_id = os.getenv("SCHEDULER_STUDENT_ID", "").strip()

    # if not student_id:
    #     raise RuntimeError(
    #         "Set SCHEDULER_STUDENT_ID in .env."
    #     )
    
    if not student_id:
        raise RuntimeError(
         "Student ID was not provided. "
         "Extract it from the authenticated MyCalendar page first."
    )

    from urllib.parse import urlencode
    from datetime import datetime

    parsed = datetime.strptime(reference_date, "%Y-%m-%d")
    date_param = parsed.strftime("%a %b %d %Y")

    params = urlencode({
        "INS_Id": institution_id,
        "STU_Id": student_id,
        "AAS_Id": academic_session_id,
        "date": date_param,
    })

    url = f"{BASE_URL}/Home/MyCalendarMonthwise?{params}"

    # IMPORTANT: The portal expects POST, not GET.
    response = page.request.post(url, timeout=60_000)

    if not response.ok:
        print("HTTP status:", response.status)
        raise RuntimeError(
            f"Month-wise request failed: HTTP {response.status}"
        )

    html = response.text()

    if "cnt-month" not in html:
        raise RuntimeError(
            "Response did not contain Month-wise calendar HTML. "
            "The session may have expired or the response format changed."
        )

    return html
