"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export interface PublicAccount {
  sid: number;
  googleConnected: boolean;
  status: string;
  lastSync: string | null;
  counts: Record<string, number>;
}

interface DashboardClientProps {
  initialAccount: PublicAccount | null;
  initialCsrf: string | null;
  initialError: string | null;
  months: string[];
  autoSync: boolean;
}

export default function DashboardClient({
  initialAccount,
  initialCsrf,
  initialError,
  months,
  autoSync,
}: DashboardClientProps) {
  const router = useRouter();
  const [csrf, setCsrf] = useState<string | null>(initialCsrf);
  const [account, setAccount] = useState<PublicAccount | null>(initialAccount);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const autoSyncTriggered = useRef(false);

  const ensureCsrf = useCallback(async (): Promise<string> => {
    if (csrf) return csrf;
    const res = await fetch("/api/session", { cache: "no-store" });
    const data = (await res.json()) as { csrf: string };
    setCsrf(data.csrf);
    return data.csrf;
  }, [csrf]);

  useEffect(() => {
    if (!csrf) {
      ensureCsrf().catch(() => { });
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => { });
    }
  }, [csrf, ensureCsrf]);

  const handleSync = useCallback(async () => {
    setError(null);
    setBusy("Synchronizing schedule...");
    setAccount((prev) => (prev ? { ...prev, status: "Synchronizing" } : prev));
    try {
      const token = await ensureCsrf();
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ csrf: token }),
      });
      const data = (await res.json()) as {
        status?: string;
        counts?: Record<string, number>;
        lastSync?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Sync failed.");
      } else {
        setAccount((prev) =>
          prev
            ? {
              ...prev,
              status: data.status ?? prev.status,
              counts: data.counts ?? prev.counts,
              lastSync: data.lastSync ?? prev.lastSync,
            }
            : prev
        );
      }
      router.refresh();
    } catch {
      setError("Network error while synchronizing.");
    } finally {
      setBusy(null);
    }
  }, [ensureCsrf, router]);

  useEffect(() => {
    if (autoSync && account?.googleConnected && !autoSyncTriggered.current) {
      autoSyncTriggered.current = true;
      window.history.replaceState({}, "", "/");
      handleSync();
    }
  }, [autoSync, account?.googleConnected, handleSync]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy("Verifying scheduler login...");
    try {
      const token = await ensureCsrf();
      const res = await fetch("/api/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          email,
          password,
          consent: consent ? "yes" : "no",
          csrf: token,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sid?: number;
        csrf?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Login failed.");
        return;
      }
      if (data.csrf) setCsrf(data.csrf);
      if (data.sid) {
        setAccount({
          sid: data.sid,
          googleConnected: false,
          status: "Connect to IIM Amritsar's Google Calendar",
          lastSync: null,
          counts: {},
        });
      }
      setPassword("");
      router.refresh();
    } catch {
      setError("Network error while connecting to scheduler.");
    } finally {
      setBusy(null);
    }
  }

  async function handleConnectGoogle() {
    setError(null);
    setBusy("Redirecting to Google...");
    try {
      const token = await ensureCsrf();
      const res = await fetch("/api/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ csrf: token }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error ?? "Could not start Google authorization.");
        setBusy(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Network error while starting Google authorization.");
      setBusy(null);
    }
  }

  async function handleDisconnect() {
    setError(null);
    setBusy("Disconnecting account...");
    try {
      const token = await ensureCsrf();
      const res = await fetch("/api/disconnect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ csrf: token }),
      });
      if (!res.ok) {
        setError("Failed to disconnect account.");
        return;
      }
      setAccount(null);
      setCsrf(null);
      setEmail("");
      setPassword("");
      setConsent(false);
      router.refresh();
    } catch {
      setError("Network error while disconnecting.");
    } finally {
      setBusy(null);
    }
  }

  const countEntries = account ? Object.entries(account.counts) : [];
  const isSyncing =
    busy !== null ||
    account?.status === "Queued" ||
    account?.status === "Synchronizing";

  return (
    <main className={!account ? "login-page" : undefined}>
      <header>
        <span>IIM AMRITSAR · STUDENT TOOL</span>
        <h1>Campus Calendar Sync</h1>
        <p>Your academic schedule, automatically in Google Calendar.</p>
      </header>

      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}

      {!account ? (
        <section>
          <h2>Connect your scheduler</h2>
          <form onSubmit={handleLogin}>
            <label>
              Scheduler email
              <input
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={busy !== null}
              />
            </label>
            <label>
              Scheduler password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={busy !== null}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                name="consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                required
                disabled={busy !== null}
              />
              <span>
                I agree with the <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms of Service</Link>
              </span>
            </label>
            
           

            <button type="submit" disabled={busy !== null}>
              {busy ?? "Connect scheduler"}
            </button>
          </form>
          {/* <p className="muted">Use only your own account. This is an unofficial pilot.</p> */}
        </section>
      ) : (
        <>
          <section>
            <h2>Connection status</h2>
            <p>Scheduler connected · Student {account.sid}</p>
            <p>
              Google Calendar:{" "}
              {account.googleConnected ? "Connected" : "Not connected"}
            </p>
            <p className="status" role="status">
              {busy ?? account.status}
            </p>

            {!account.googleConnected ? (
              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={busy !== null}
              >
                {busy ?? "Connect Google Calendar"}
              </button>
            ) : (
              <>
                <p>Last successful sync: {account.lastSync ?? "Not yet"}</p>
                <p>Daily sync: 05:00 IST (scheduled via Vercel Cron)</p>
                <button type="button" onClick={handleSync} disabled={isSyncing}>
                  {isSyncing ? "Synchronizing..." : "Sync now"}
                </button>
                <a
                  href="https://calendar.google.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Google Calendar ↗
                </a>
              </>
            )}
          </section>

          <section>
            <h2>Synchronization window</h2>
            {months.map((month) => (
              <div className="month" key={month}>
                {month}
              </div>
            ))}
            {countEntries.length > 0 && (
              <div className="stats">
                {countEntries.map(([key, value]) => (
                  <div key={key}>
                    <strong>{value}</strong>
                    <span>{key}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2>Account controls</h2>
            <button
              type="button"
              className="secondary"
              onClick={handleDisconnect}
              disabled={busy !== null}
            >
              Disconnect and delete stored credentials
            </button>
            <p className="muted">
              Existing calendar events remain. Revoke Google access in your Google
              account if desired. Keep this browser session to manage your
              connection.
            </p>
          </section>
        </>
      )}

      <footer>
        {/* <div>Lectures 75 min · Exams assumed 150 min · Asia/Kolkata</div> */}
        {/* <div className="footer-links">
          <Link href="/privacy">Privacy Policy</Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms">Terms of Service</Link>
        </div> */}
      </footer>
    </main>
  );
}
