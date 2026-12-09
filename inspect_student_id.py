
import re
from playwright.sync_api import sync_playwright
from authentication import authenticated_context

def main():
    pw = sync_playwright().start()
    context = None

    try:
        _, context, page = authenticated_context(pw)

        html = page.content()

        print("\nDashboard URL:", page.url)
        print("Page title:", page.title())

        # Look for references to student IDs in the page HTML
        patterns = [
            r".{0,100}STU_Id.{0,150}",
            r".{0,100}StudentId.{0,150}",
            r".{0,100}Student_Id.{0,150}",
            r".{0,100}student.?id.{0,150}",
        ]

        print("\n--- Possible student ID references ---")

        for pattern in patterns:
            matches = re.findall(pattern, html, re.IGNORECASE)
            for match in matches[:10]:
                print(match[:300])

        # Inspect links that may contain the student ID
        print("\n--- Links containing student-related parameters ---")

        links = page.locator("a").evaluate_all(
            """els => els.map(a => a.href)
            .filter(h => /STU_Id|StudentId|student/i.test(h))"""
        )

        for link in links:
            print(link)

        print("\nInspection complete.")

    finally:
        if context:
            context.browser.close()
        pw.stop()

if __name__ == "__main__":
    main()
