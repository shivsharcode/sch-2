# IIM Scheduler Agent — Milestone 1: Month-wise parser

This first milestone parses a saved Month-wise HTML response. It deliberately does **not** call the Day-wise endpoint and does **not** connect to Google Calendar yet.

## Rules implemented
- Only the Month-wise response is parsed.
- Lecture end = start + 75 minutes.
- Examination end time remains `None` (unspecified).
- `S14` is parsed as session number 14, not a classroom.
- `cancelled` CSS class becomes status `CANCELLED`.
- The Month-wise response does not provide classroom data, so `classroom` remains empty.
- The response's `.todayM` marker anchors the calendar grid; only dates in the requested month are retained.

## Setup (Windows PowerShell)
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
pytest -q
```

## Parse the supplied sample
```powershell
python parse_sample.py
```

This writes `output/december_2026_schedule.csv` and prints a preview.

## Important next step
The HTML sample was copied from an authenticated browser response. Login/session handling is not implemented yet. We should inspect the login form and session behavior before implementing `requests.Session` or Playwright authentication. Do not paste passwords, cookies, or authentication tokens into chat or source code.

## Milestone 2: authenticated live extraction

The login HTML confirms these selectors:
- Form: `#loginForm` (POST to `/User/Login`)
- Email: `#Email`
- Password: `#Password`
- Submit: `#loginForm input[type="submit"]`
- Anti-forgery token: generated in the form as `__RequestVerificationToken`; Playwright submits the actual form so the token and cookies are handled by the browser.

### Configure credentials
```powershell
Copy-Item .env.example .env
# Edit .env locally. Never commit or share it.
python -m playwright install chromium
```

Set your own portal student ID in `.env` as `SCHEDULER_STUDENT_ID`. The ID seen in an example request must not be assumed to be yours.

### Fetch a live month
```powershell
python fetch_month.py
```
Enter a month such as `2026-12`. The visible Chromium browser logs in and fetches only `/Home/MyCalendarMonthwise`. If the portal presents a verification challenge, complete it manually in the browser. The authenticated browser state is saved under `.session/` and must remain private.

This milestone only downloads/parses the schedule. It does not write to Google Calendar or delete any events.

## Milestone 3: Google Calendar synchronization

The project now includes `calendar_sync.py`. It supports a preview-first workflow and uses a dedicated calendar named **IIM Amritsar – Academic Schedule**.

### Configure Google OAuth (one-time)
1. Open Google Cloud Console and create/select a project.
2. Enable **Google Calendar API** for that project.
3. Configure the OAuth consent screen. If the app is in Testing, add your Google account as a test user.
4. Create an OAuth Client ID with application type **Desktop app**.
5. Download the JSON file and save it in this project folder as `client_secret.json`.
6. Keep `client_secret.json`, `.session/google_token.json`, and `data/calendar_sync.sqlite3` private. They are excluded by `.gitignore`.

Install the added packages:
```powershell
python -m pip install -r requirements.txt
```

### Preview first (does not contact Google)
```powershell
python calendar_sync.py output/2026-12_schedule.csv --dry-run
```

### Apply the sync
```powershell
python calendar_sync.py output/2026-12_schedule.csv --apply
```
The first apply opens a browser for Google authorization and creates the dedicated calendar if it does not already exist.

### Sync behavior and safeguards
- A local SQLite mapping stores the stable identity of each source event and its Google event ID.
- Re-running the same CSV updates nothing if events are unchanged.
- A lecture moved to a different date/time is updated using its stable course/section/session identity rather than duplicated.
- A source event marked `CANCELLED` deletes its previously mapped Google Calendar event.
- Only events represented in the supplied CSV are touched; events absent from a CSV are not deleted. This makes month-by-month syncing safer.
- Lectures use the parsed 75-minute end time.
- Exams set `endTimeUnspecified=true`. Google Calendar's API still requires an `end` value for compatibility; the integration uses a one-minute technical placeholder and clearly documents that it is **not** an inferred exam duration.
- All timed events use `Asia/Kolkata`.

### Recommended monthly workflow
1. Run `python fetch_month.py` and enter the month.
2. Review the generated CSV.
3. Run the `--dry-run` preview.
4. Run `--apply` only after the preview looks correct.

The first integration is intentionally command-line and local. A Streamlit interface and automatic scheduled syncing can be added after this flow is verified.
