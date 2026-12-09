import crypto from "node:crypto";
import { cookies } from "next/headers";
import { constantTimeEqual, decryptWithKey, deriveKey, encryptWithKey } from "./crypto";

export const SESSION_COOKIE_NAME = "campus_session";

export interface SessionData {
  uid?: string;
  csrf: string;
  oauthState?: string;
  codeVerifier?: string;
  error?: string;
}

function getSessionKey(): Buffer {
  return deriveKey(process.env.APP_SECRET ?? "");
}

export function isCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE !== undefined) {
    return process.env.COOKIE_SECURE === "1" || process.env.COOKIE_SECURE === "true";
  }
  return process.env.NODE_ENV === "production";
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function encodeSessionCookie(data: SessionData): string {
  return encryptWithKey(JSON.stringify(data), getSessionKey());
}

export function decodeSessionCookie(raw: string | undefined): SessionData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decryptWithKey(raw, getSessionKey())) as Partial<SessionData>;
    if (!parsed || typeof parsed.csrf !== "string" || !parsed.csrf) {
      return null;
    }
    return {
      uid: typeof parsed.uid === "string" ? parsed.uid : undefined,
      csrf: parsed.csrf,
      oauthState: typeof parsed.oauthState === "string" ? parsed.oauthState : undefined,
      codeVerifier: typeof parsed.codeVerifier === "string" ? parsed.codeVerifier : undefined,
      error: typeof parsed.error === "string" ? parsed.error : undefined,
    };
  } catch {
    return null;
  }
}

/** Read the current encrypted session cookie, or return a fresh anonymous session. */
export async function getSession(): Promise<{ session: SessionData; isNew: boolean }> {
  const store = await cookies();
  const decoded = decodeSessionCookie(store.get(SESSION_COOKIE_NAME)?.value);
  if (decoded) {
    return { session: decoded, isNew: false };
  }
  return { session: { csrf: generateToken(32) }, isNew: true };
}

/** Persist the session cookie on the response. */
export async function saveSession(data: SessionData): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, encodeSessionCookie(data), {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

/** Delete the session cookie. */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

/** Verify a submitted CSRF token against the session cookie's CSRF token. */
export function verifyCsrf(sessionCsrf: string, submitted: string | null | undefined): boolean {
  if (!sessionCsrf || !submitted) return false;
  return constantTimeEqual(sessionCsrf, submitted);
}
