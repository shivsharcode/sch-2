
"""Log in and fetch one month's Month-wise HTML response."""
import re
from datetime import date
from pathlib import Path

import pandas as pd
from playwright.sync_api import sync_playwright

from authentication import (
    authenticated_context,
    fetch_monthwise_html,
    BASE_URL,
)
from schedule_parser import parse_monthwise_html


def extract_student_id(html: str) -> int:
    """Extract STU_Id from the authenticated MyCalendar page."""

    match = re.search(
        r"\bvar\s+STU_Id\s*=\s*(\d+)\s*;",
        html
    )

    if not match:
        raise RuntimeError(
            "Could not find STU_Id in MyCalendar page. "
            "Please check whether login was successful."
        )

    return int(match.group(1))


def main() -> None:
    month = input("Month to fetch (YYYY-MM, e.g. 2026-12): ").strip()
    reference_date = date.fromisoformat(f"{month}-01")

    pw = sync_playwright().start()
    context = None

    try:
        # Step 1: Authenticate using your existing login flow.
        pw_obj, context, page = authenticated_context(pw)

        # Step 2: Open the authenticated calendar page.
        page.goto(
            f"{BASE_URL}/Home/MyCalendar",
            wait_until="domcontentloaded"
        )

        # Step 3: Extract the student ID from its JavaScript.
        calendar_html = page.content()
        student_id = extract_student_id(calendar_html)

        print(f"Detected Student ID: {student_id}")

        # Step 4: Fetch the Month-wise HTML using the detected ID.
        html = fetch_monthwise_html(
            page,
            reference_date.isoformat(),
            student_id=str(student_id)
        )

        # Step 5: Save the raw HTML response.
        Path("data").mkdir(exist_ok=True)
        raw_path = Path("data") / f"{month}_monthwise_live.html"
        raw_path.write_text(html, encoding="utf-8")

        # Step 6: Parse the schedule.
        events = parse_monthwise_html(html, reference_date)

        # Step 7: Save the CSV.
        Path("output").mkdir(exist_ok=True)
        csv_path = Path("output") / f"{month}_schedule.csv"

        pd.DataFrame(
            [event.to_dict() for event in events]
        ).to_csv(csv_path, index=False)

        print(f"Extracted {len(events)} records.")
        print(f"Raw response: {raw_path}")
        print(f"CSV: {csv_path}")

    finally:
        if context:
            context.browser.close()

        pw.stop()


if __name__ == "__main__":
    main()



# """Log in and fetch one month's Month-wise HTML response."""
# from datetime import date
# from pathlib import Path

# from playwright.sync_api import sync_playwright

# from authentication import authenticated_context, fetch_monthwise_html
# from schedule_parser import parse_monthwise_html


# def main() -> None:
#     month = input("Month to fetch (YYYY-MM, e.g. 2026-12): ").strip()
#     reference_date = date.fromisoformat(f"{month}-01")

#     pw = sync_playwright().start()
#     context = None
#     try:
#         pw_obj, context, page = authenticated_context(pw)
#         html = fetch_monthwise_html(page, reference_date.isoformat())
#         Path("data").mkdir(exist_ok=True)
#         raw_path = Path("data") / f"{month}_monthwise_live.html"
#         raw_path.write_text(html, encoding="utf-8")
#         events = parse_monthwise_html(html, reference_date)
#         Path("output").mkdir(exist_ok=True)
#         import pandas as pd
#         csv_path = Path("output") / f"{month}_schedule.csv"
#         pd.DataFrame([event.to_dict() for event in events]).to_csv(csv_path, index=False)
#         print(f"Extracted {len(events)} records.")
#         print(f"Raw response: {raw_path}")
#         print(f"CSV: {csv_path}")
#     finally:
#         if context:
#             context.browser.close()
#         pw.stop()


# if __name__ == "__main__":
#     main()


# # new

# from playwright.sync_api import sync_playwright
# from authentication import authenticated_context, BASE_URL

# def main():
#     pw = sync_playwright().start()
#     context = None

#     try:
#         _, context, page = authenticated_context(pw)

#         # Capture requests made by the scheduler's own interface.
#         def log_request(request):
#             if "Calendar" in request.url or "calendar" in request.url:
#                 print("\n--- CALENDAR REQUEST ---")
#                 print("Method:", request.method)
#                 print("URL:", request.url)
#                 print("Post data:", request.post_data)

#         page.on("request", log_request)

#         page.goto(
#             f"{BASE_URL}/Home/MyCalendar",
#             wait_until="domcontentloaded"
#         )

#         print("\nCalendar page:", page.url)

#         dropdown = page.locator("#CalenderOption")
#         print("Dropdown exists:", dropdown.count() > 0)

#         if dropdown.count():
#             print("Current selection:", dropdown.input_value())

#             # Trigger the Month selection through the actual UI.
#             dropdown.select_option("Week")
#             page.wait_for_timeout(1500)

#             dropdown.select_option("Month")
#             page.wait_for_timeout(5000)

#         print("\nFinal page:", page.url)
#         input("\nPress Enter to close the browser...")

#     finally:
#         if context:
#             context.browser.close()
#         pw.stop()


# if __name__ == "__main__":
#     main()
