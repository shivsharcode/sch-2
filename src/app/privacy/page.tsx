import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy · Campus Calendar",
  description: "Privacy Policy for Campus Calendar (IIM Amritsar schedule sync).",
};

export default function PrivacyPage() {
  return (
    <main>
      <header>
        <span>IIM AMRITSAR · STUDENT TOOL</span>
        <h1>Privacy Policy</h1>
        <p>How Campus Calendar handles your credentials, schedule, and Google Calendar access.</p>
      </header>

      <section className="legal">
        <h2>1. Information We Collect</h2>
        <ul>
          <li>
            <strong>Scheduler Credentials:</strong> Your IIM Amritsar academic scheduler
            email, password, and student ID (<code>STU_Id</code>) provided with your
            explicit consent to fetch your schedule.
          </li>
          <li>
            <strong>Google OAuth Tokens:</strong> Access and refresh tokens granted via
            Google OAuth 2.0 solely for the <code>https://www.googleapis.com/auth/calendar</code>{" "}
            scope, along with the ID of the dedicated secondary calendar created by this app
            (<em>IIM Amritsar – Academic Schedule (Web)</em>).
          </li>
          <li>
            <strong>Sync Metadata:</strong> Last sync timestamp, sync status, and aggregate
            event action counts (created, updated, deleted, unchanged). Raw schedule HTML
            files are not stored.
          </li>
        </ul>

        <h2>2. How We Use Your Data</h2>
        <p>
          Your information is used strictly to authenticate with the IIM Amritsar academic
          scheduler portal, extract your class and exam timetable for the current and next two
          months, and synchronize those events into your dedicated Google Calendar.
        </p>
        <p>
          Campus Calendar does <strong>not</strong> sell, rent, share, or use your Google
          user data or academic credentials for advertising, profiling, or third-party
          analytics.
        </p>

        <h2>3. Storage, Encryption &amp; Security</h2>
        <ul>
          <li>
            Scheduler credentials and Google OAuth tokens are encrypted at rest using{" "}
            <strong>AES-256-GCM</strong> before being stored in PostgreSQL.
          </li>
          <li>
            Browser sessions use encrypted, <code>HttpOnly</code>, <code>SameSite=Lax</code>{" "}
            cookies with CSRF protection.
          </li>
          <li>
            Synchronization only creates, updates, or deletes events owned by this
            application inside its dedicated secondary calendar; unrelated calendars and
            personal events are never modified.
          </li>
        </ul>

        <h2>4. Data Retention &amp; Deletion</h2>
        <p>
          Your encrypted credentials and tokens remain stored only while your account is
          connected for daily automated synchronization. You can delete all stored
          credentials and tokens immediately at any time by clicking{" "}
          <strong>Disconnect and delete stored credentials</strong> on the{" "}
          <Link href="/">main page</Link>.
        </p>
        <p>
          You can also revoke Google Calendar access independently from your{" "}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Account Permissions
          </a>{" "}
          page.
        </p>

        <h2>5. Google API Services User Data Policy</h2>
        <p>
          Campus Calendar&apos;s use and transfer of information received from Google APIs
          adheres to the Google API Services User Data Policy, including the Limited Use
          requirements.
        </p>
      </section>

      <footer>
        <div className="footer-links">
          <Link href="/">← Back to Campus Calendar</Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms">Terms of Service</Link>
        </div>
      </footer>
    </main>
  );
}
