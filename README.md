# Campus Calendar (Vercel / Next.js)

Automated IIM Amritsar schedule synchronization to Google Calendar, converted to a **Next.js (App Router, TypeScript) + PostgreSQL + Vercel Cron** stack for serverless deployment on Vercel.

## Architecture

- **Framework**: Next.js 15 (App Router, TypeScript, PWA manifest & service worker)
- **Portal Extractor**: Pure HTTP (`fetch` + `cheerio` + cookie jar) against `scheduler.iimamritsar.ac.in` — no Playwright/Chromium binary required
- **Database**: PostgreSQL (`pg`) via `DATABASE_URL` (compatible with Neon, Supabase, Vercel Postgres, or local Postgres)
- **Encryption & Sessions**: AES-256-GCM encrypted credentials/tokens at rest (`ENCRYPTION_KEY`) and encrypted `HttpOnly` session cookies (`APP_SECRET`) with CSRF protection
- **Google Calendar Sync**: Direct OAuth 2.0 (PKCE) + Google Calendar REST v3 reconciliation (`IIM Amritsar – Academic Schedule (Web)`)
- **Daily Automation**: Vercel Cron (`vercel.json`) triggering `GET /api/cron/daily` at `23:30 UTC` (`05:00 IST`)

## Environment Variables

Copy `.env.example` to `.env.local` for local development or configure these in Vercel Project Settings:

| Variable | Description |
| --- | --- |
| `APP_SECRET` | Random 32+ char secret for encrypting/signing session cookies |
| `ENCRYPTION_KEY` | 32-byte encryption key (`base64`, `base64url`, or 64-char `hex`) |
| `DATABASE_URL` | PostgreSQL connection string (`postgresql://...`) |
| `GOOGLE_CLIENT_ID` | Google Cloud Web Application OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | Google Cloud Web Application OAuth Client Secret |
| `GOOGLE_REDIRECT_URI` | Exact callback URL (`http://localhost:3000/api/oauth/callback` locally, `https://YOUR-APP.vercel.app/api/oauth/callback` in production) |
| `CRON_SECRET` | Secret token used by Vercel Cron (`Authorization: Bearer <CRON_SECRET>`) |
| `COOKIE_SECURE` | `0` for local `http://localhost`, `1` for HTTPS (Vercel) |

## Local Development

```bash
npm install
cp .env.example .env.local
# Fill in DATABASE_URL, APP_SECRET, ENCRYPTION_KEY, and Google OAuth credentials
npm run dev
```

Run tests and typechecks:

```bash
npm test
npm run typecheck
npm run build
```

## Deploying to Vercel

1. Push this repository to GitHub/GitLab/Bitbucket and import it in **Vercel**.
2. Attach a **PostgreSQL** database from Vercel Marketplace (e.g. **Neon** or **Supabase**) so `DATABASE_URL` is provisioned.
3. In **Google Cloud Console**, enable **Google Calendar API** and create a **Web application** OAuth Client ID with authorized redirect URI:
   `https://YOUR-DOMAIN.vercel.app/api/oauth/callback`
4. Configure all environment variables listed above in Vercel (`COOKIE_SECURE=1`).
5. Deploy — Vercel automatically builds the Next.js app and registers the daily cron job defined in `vercel.json`.

## Sync Rules & Limitations

- Syncs the current month and the next 2 months in `Asia/Kolkata`.
- Lectures are fixed at 75 minutes; exam end times are unspecified in the source and use a 150-minute calendar placeholder.
- Explicit cancellations delete previously synced Google Calendar events; missing records are retained to avoid data loss on partial portal responses.
- Institutional verification challenges (CAPTCHA/MFA) are not bypassed.
