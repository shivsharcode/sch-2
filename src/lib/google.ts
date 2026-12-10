import crypto from "node:crypto";
import fs from "node:fs";

export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface StoredGoogleToken {
  access_token: string;
  refresh_token: string;
  expiry_date: number; // epoch ms
  token_type?: string;
  scope?: string;
}

export interface GoogleCalendarEventPayload {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  extendedProperties: {
    private: {
      iimSourceKey: string;
      iimWebOwner?: string;
    };
  };
}

export interface RemoteCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

export interface CalendarClient {
  createCalendar(summary: string, timeZone: string): Promise<string>;
  listOwnedEvents(calendarId: string, owner: string): Promise<RemoteCalendarEvent[]>;
  insertEvent(calendarId: string, payload: GoogleCalendarEventPayload): Promise<void>;
  updateEvent(
    calendarId: string,
    eventId: string,
    payload: GoogleCalendarEventPayload
  ): Promise<void>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
}

interface RawWebClientJson {
  web?: {
    client_id?: string;
    client_secret?: string;
    redirect_uris?: string[];
  };
}

export function getGoogleOAuthConfig(originFallback?: string): GoogleOAuthConfig {
  let clientId = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
  let clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  let jsonRedirectUri: string | undefined;

  if (!clientId || !clientSecret) {
    const rawJson = (process.env.GOOGLE_WEB_CLIENT_JSON ?? "").trim();
    const clientFile = (process.env.GOOGLE_WEB_CLIENT_FILE ?? "").trim();
    let parsed: RawWebClientJson | null = null;

    if (rawJson) {
      parsed = JSON.parse(rawJson) as RawWebClientJson;
    } else if (clientFile && fs.existsSync(clientFile)) {
      parsed = JSON.parse(fs.readFileSync(clientFile, "utf8")) as RawWebClientJson;
    }

    if (parsed?.web) {
      clientId = clientId || (parsed.web.client_id ?? "").trim();
      clientSecret = clientSecret || (parsed.web.client_secret ?? "").trim();
      jsonRedirectUri = parsed.web.redirect_uris?.[0];
    }
  }

  if (!clientId || !clientSecret) {
    throw new Error(
      "Google OAuth credentials missing. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or GOOGLE_WEB_CLIENT_JSON)."
    );
  }

  const redirectUri =
    (process.env.GOOGLE_REDIRECT_URI ?? "").trim() ||
    (originFallback ? `${originFallback}/api/oauth/callback` : "") ||
    (jsonRedirectUri ?? "").trim();

  if (!redirectUri) {
    throw new Error("GOOGLE_REDIRECT_URI is required.");
  }

  return { clientId, clientSecret, redirectUri };
}

export function buildAuthorizationUrl(config: GoogleOAuthConfig): {
  url: string;
  state: string;
  codeVerifier: string;
} {
  const state = crypto.randomBytes(32).toString("base64url");
  const codeVerifier = crypto.randomBytes(48).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return {
    url: `${GOOGLE_AUTH_URL}?${params.toString()}`,
    state,
    codeVerifier,
  };
}

export async function exchangeCodeForTokens(params: {
  config: GoogleOAuthConfig;
  code: string;
  codeVerifier: string;
}): Promise<StoredGoogleToken> {
  const body = new URLSearchParams({
    client_id: params.config.clientId,
    client_secret: params.config.clientSecret,
    redirect_uri: params.config.redirectUri,
    grant_type: "authorization_code",
    code: params.code,
    code_verifier: params.codeVerifier,
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "OAuth token exchange failed.");
  }

  if (!data.refresh_token) {
    throw new Error("No refresh token returned by Google. Re-authorize with consent prompt.");
  }

  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expiry_date: Date.now() + (data.expires_in ?? 3600) * 1000,
    token_type: data.token_type,
    scope: data.scope,
  };
}

export async function refreshGoogleTokenIfNeeded(
  tokenJson: string,
  originFallback?: string
): Promise<{ accessToken: string; updatedTokenJson: string | null }> {
  const token = JSON.parse(tokenJson) as StoredGoogleToken;

  if (token.access_token && token.expiry_date && token.expiry_date > Date.now() + 60_000) {
    return { accessToken: token.access_token, updatedTokenJson: null };
  }

  if (!token.refresh_token) {
    throw new Error("Stored Google token has no refresh token.");
  }

  const config = getGoogleOAuthConfig(originFallback);
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: token.refresh_token,
    grant_type: "refresh_token",
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
    error?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(data.error || "Failed to refresh Google access token.");
  }

  const updated: StoredGoogleToken = {
    ...token,
    access_token: data.access_token,
    expiry_date: Date.now() + (data.expires_in ?? 3600) * 1000,
    token_type: data.token_type ?? token.token_type,
    scope: data.scope ?? token.scope,
  };

  return {
    accessToken: updated.access_token,
    updatedTokenJson: JSON.stringify(updated),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGoogleError(status: number, bodyText: string): boolean {
  if (status === 429 || (status >= 500 && status <= 599)) {
    return true;
  }
  if (status === 403) {
    return /rateLimitExceeded|userRateLimitExceeded|quotaExceeded/i.test(bodyText);
  }
  return false;
}

function parseRetryAfterMs(res: Response): number | null {
  const header = res.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

async function googleApiFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
  maxAttempts = 5
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(`${GOOGLE_CALENDAR_API}${path}`, {
        ...init,
        headers,
        signal: init.signal ?? AbortSignal.timeout(20_000),
      });

      if (res.status === 204) {
        return undefined as T;
      }

      const text = await res.text();
      if (res.ok) {
        return (text ? JSON.parse(text) : undefined) as T;
      }

      // Ignore missing events on DELETE (already deleted remotely).
      if ((init.method ?? "GET").toUpperCase() === "DELETE" && (res.status === 404 || res.status === 410)) {
        return undefined as T;
      }

      const err = new Error(`Google Calendar API error (${res.status}): ${text}`);
      if (attempt < maxAttempts && isRetryableGoogleError(res.status, text)) {
        const retryAfter = parseRetryAfterMs(res);
        const backoff = retryAfter ?? 350 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
        await sleep(Math.min(backoff, 8_000));
        lastError = err;
        continue;
      }

      throw err;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const isAbortOrNetwork =
        error.name === "TimeoutError" ||
        error.name === "AbortError" ||
        error instanceof TypeError;

      if (attempt < maxAttempts && isAbortOrNetwork) {
        const backoff = 350 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
        await sleep(Math.min(backoff, 8_000));
        lastError = error;
        continue;
      }
      throw error;
    }
  }

  throw lastError ?? new Error("Google Calendar API request failed after retries.");
}

export function createGoogleCalendarClient(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): CalendarClient {
  return {
    async createCalendar(summary: string, timeZone: string): Promise<string> {
      const created = await googleApiFetch<{ id: string }>(
        accessToken,
        "/calendars",
        {
          method: "POST",
          body: JSON.stringify({ summary, timeZone }),
        },
        fetchImpl
      );
      return created.id;
    },

    async listOwnedEvents(calendarId: string, owner: string): Promise<RemoteCalendarEvent[]> {
      const items: RemoteCalendarEvent[] = [];
      let pageToken: string | undefined;

      while (true) {
        const params = new URLSearchParams({
          privateExtendedProperty: `iimWebOwner=${owner}`,
          showDeleted: "false",
          maxResults: "2500",
        });
        if (pageToken) {
          params.set("pageToken", pageToken);
        }

        const result = await googleApiFetch<{
          items?: RemoteCalendarEvent[];
          nextPageToken?: string;
        }>(
          accessToken,
          `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
          {},
          fetchImpl
        );

        if (result.items) {
          items.push(...result.items);
        }
        pageToken = result.nextPageToken;
        if (!pageToken) break;
      }

      return items;
    },

    async insertEvent(calendarId: string, payload: GoogleCalendarEventPayload): Promise<void> {
      await googleApiFetch(
        accessToken,
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
        fetchImpl
      );
    },

    async updateEvent(
      calendarId: string,
      eventId: string,
      payload: GoogleCalendarEventPayload
    ): Promise<void> {
      await googleApiFetch(
        accessToken,
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        },
        fetchImpl
      );
    },

    async deleteEvent(calendarId: string, eventId: string): Promise<void> {
      await googleApiFetch(
        accessToken,
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        { method: "DELETE" },
        fetchImpl
      );
    },
  };
}
