import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service · Campus Calendar",
  description: "Terms of Service for Campus Calendar (IIM Amritsar schedule sync).",
};

export default function TermsPage() {
  return (
    <main>
      <header>
        <span>IIM AMRITSAR · STUDENT TOOL</span>
        <h1>Terms of Service</h1>
        <p>Guidelines and terms for using Campus Calendar.</p>
      </header>

      <section className="legal">
        <h2>1. Unofficial Student Tool</h2>
        <p>
          Campus Calendar is an independent, unofficial student utility designed to sync
          academic timetables from the IIM Amritsar scheduler portal into Google Calendar.
          It is not an official service of IIM Amritsar.
        </p>

        <h2>2. Authorized Use</h2>
        <ul>
          <li>
            You may use this application only with your own authorized IIM Amritsar
            scheduler account and Google account.
          </li>
          <li>
            By connecting your scheduler account, you explicitly authorize encrypted storage
            of your credentials and Google OAuth refresh token for manual and daily
            automated synchronization.
          </li>
          <li>
            Do not attempt to access other users&apos; data, disrupt service availability, or
            circumvent institutional authentication controls.
          </li>
        </ul>

        <h2>3. Schedule Accuracy &amp; Limitations</h2>
        <ul>
          <li>
            Lecture durations are mapped to 75 minutes based on the Month-wise scheduler
            view.
          </li>
          <li>
            Examination end times are not provided by the Month-wise portal view and default
            to a 150-minute placeholder in Google Calendar; always verify actual exam
            timings from official institute notices.
          </li>
          <li>
            Classroom details are not exposed by the Month-wise portal response and are
            omitted.
          </li>
          <li>
            If the institutional portal is unavailable, changes its format, or requires a
            manual verification challenge (such as CAPTCHA or MFA), automated sync may fail
            until you manually retry or reconnect.
          </li>
        </ul>

        <h2>4. Disclaimer of Warranties &amp; Liability</h2>
        <p>
          This service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;
          without warranties of any kind. Always cross-check critical academic dates,
          exams, and cancellations against the official IIM Amritsar scheduler portal. The
          maintainers are not liable for missed classes, exams, or schedule discrepancies.
        </p>

        <h2>5. Termination &amp; Disconnection</h2>
        <p>
          You may stop using the service and delete your stored credentials and tokens at
          any time using <strong>Disconnect and delete stored credentials</strong> on the{" "}
          <Link href="/">main page</Link>. Previously synced events in your Google Calendar
          remain untouched unless you remove the calendar manually.
        </p>
      </section>

      <footer>
        <div className="footer-links">
          <Link href="/">← Back to Campus Calendar</Link>
          <span aria-hidden="true">·</span>
          <Link href="/privacy">Privacy Policy</Link>
        </div>
      </footer>
    </main>
  );
}
