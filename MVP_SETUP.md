# Campus Calendar — MVP pilot

This is a single-process Flask pilot built on the supplied CLI. Use only with institutional permission and consenting test users. Not a production authentication system: the browser session is the account access key; clearing cookies loses management access. Do not expose broadly until durable account login, rate limits, account recovery and operational monitoring are added.

## Windows local demo

1. Activate your existing Python 3.12 environment. `python -m pip install -r requirements.txt` and `python -m playwright install chromium`.
2. Copy `.env.example` to `.env` (merge with your existing local CLI variables if needed). Generate independent secrets:
   - `python -c "import secrets; print(secrets.token_hex(32))"`
   - `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
   Set APP_SECRET and ENCRYPTION_KEY respectively. Keep both private and stable.
3. In Google Cloud enable Calendar API, configure OAuth consent screen, add test Google accounts, create a **Web application** OAuth client (not the existing desktop client). Add exact authorized redirect URI `http://localhost:8000/oauth/callback`. Save downloaded JSON as `google_web_client.json` in project root. Never commit it.
4. Run `python app.py`, open `http://localhost:8000`. Enter your own scheduler credentials, consent, connect Google, wait for sync. The dashboard refreshes during work. A new dedicated calendar named IIM Amritsar – Academic Schedule (Web) avoids modifying your old CLI calendar.
5. Run `python -m pytest -q`. Existing CLI remains available.

## Mobile / hosted demonstration

Deploy Dockerfile to a continuously running single-instance container host with HTTPS, persistent volume mounted at /data, and secret environment variables. Mount OAuth client JSON as a secret file and set GOOGLE_WEB_CLIENT_FILE to its path. Set GOOGLE_REDIRECT_URI to `https://YOUR-HOST/oauth/callback`, register that exact URI in Google Cloud, COOKIE_SECURE=1, APP_DATA=/data. Do not scale to multiple processes/replicas. Flask built-in server is suitable only for controlled pilot; for wider use run a production WSGI server with a single worker and explicitly start scheduler once. Open HTTPS URL on mobile and use browser Add to Home Screen. No offline private data is cached. Localhost OAuth is not usable from another device; use hosted HTTPS for mobile demo.

## Behavior and limitations

- Fetches previous/current/next months in IST with one isolated headless browser per extraction. Portal challenges are not bypassed. If headless login is blocked, automatic sync cannot work until an approved authentication approach exists.
- Daily job starts at 05:00 IST while process is alive; accounts processed sequentially. No durable missed-run catch-up. Google test-mode refresh tokens may expire after seven days. A failed sync shows generic status; disconnect/reconnect to replace credentials. Disconnect removes local secrets, not remote calendar or Google grant; revoke grant separately.
- Explicit cancellations delete owned events; lecture reschedules with stable session identity update. Missing records are deliberately retained because source may be incomplete; exams moved to another time may leave old events. Cross-term session identity collisions can cause incorrect matching; ambiguous active records abort. No guarantee of recovery from interruption during calendar creation. Reconnecting creates a separate calendar; delete unwanted calendars manually.
- Credentials and OAuth tokens encrypted at rest; encryption key must be stored separately. Account records isolated by random browser session ID. No raw schedule files stored by web workflow. Cookie session is not durable account login. No distributed locks, rate limits, or production-grade audit system. Do not share this pilot publicly.
- Tests: 28 passed in supplied execution environment (Python 3.13), including original 25 and 3 new mocked tests. Flask, Google API client and APScheduler unavailable in build environment; dependency installation failed. Web routes, real OAuth, browser login, hosting, mobile install and 5 AM execution have not been exercised. Run local demo before presenting. Existing parser emits a Python 3.13 date parsing deprecation warning; unchanged by request.
