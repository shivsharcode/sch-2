import * as cheerio from "cheerio";
import {
  formatIsoDate,
  formatPortalDateParam,
  getSyncMonths,
  parseMonthwiseHtml,
  type ScheduleEvent,
} from "./schedule-parser";

export const BASE_URL = "https://scheduler.iimamritsar.ac.in";
export const LOGIN_URL = `${BASE_URL}/User/Login`;
export const DASHBOARD_URL_PART = "/Home/STU_Dashboard";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type FetchLike = typeof fetch;

export class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(headers: Headers): void {
    const rawList =
      typeof headers.getSetCookie === "function"
        ? headers.getSetCookie()
        : headers.get("set-cookie")
        ? [headers.get("set-cookie") as string]
        : [];

    for (const raw of rawList) {
      const firstPart = raw.split(";")[0]?.trim();
      if (!firstPart) continue;
      const eqIdx = firstPart.indexOf("=");
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const value = firstPart.slice(eqIdx + 1).trim();
      if (value === "") {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function fetchWithRedirects(
  fetchImpl: FetchLike,
  jar: CookieJar,
  url: string,
  init: RequestInit = {},
  maxHops = 8
): Promise<{ response: Response; finalUrl: string; text: string }> {
  let currentUrl = url;
  let method = (init.method ?? "GET").toUpperCase();
  let body = init.body;
  const baseHeaders = new Headers(init.headers);

  for (let hop = 0; hop <= maxHops; hop++) {
    const headers = new Headers(baseHeaders);
    headers.set("User-Agent", USER_AGENT);
    const cookieHeader = jar.header();
    if (cookieHeader) {
      headers.set("Cookie", cookieHeader);
    }

    const response = await fetchImpl(currentUrl, {
      ...init,
      method,
      body,
      headers,
      redirect: "manual",
      signal: init.signal ?? AbortSignal.timeout(25_000),
    });

    jar.absorb(response.headers);

    const isRedirect = response.status >= 300 && response.status < 400;
    const location = response.headers.get("location");
    if (isRedirect && location) {
      currentUrl = new URL(location, currentUrl).toString();
      if (response.status === 301 || response.status === 302 || response.status === 303) {
        method = "GET";
        body = undefined;
        baseHeaders.delete("Content-Type");
      }
      continue;
    }

    const text = await response.text();
    return { response, finalUrl: currentUrl, text };
  }

  throw new Error("Too many redirects while contacting scheduler portal.");
}

export function extractStudentId(html: string): number {
  const match = /\bvar\s+STU_Id\s*=\s*(\d+)\s*;/.exec(html);
  if (!match) {
    throw new Error(
      "Could not find STU_Id in MyCalendar page. Please check whether login was successful."
    );
  }
  return Number(match[1]);
}

export function buildMonthwiseUrl(
  referenceDate: string,
  studentId: string,
  institutionId = "0",
  academicSessionId = "0"
): string {
  const params = new URLSearchParams({
    INS_Id: institutionId,
    STU_Id: studentId,
    AAS_Id: academicSessionId,
    date: formatPortalDateParam(referenceDate),
  });
  return `${BASE_URL}/Home/MyCalendarMonthwise?${params.toString()}`;
}

export async function fetchMonthwiseHtml(
  jar: CookieJar,
  referenceDate: string,
  studentId: string,
  fetchImpl: FetchLike = fetch,
  institutionId = "0",
  academicSessionId = "0"
): Promise<string> {
  if (!studentId) {
    throw new Error(
      "Student ID was not provided. Extract it from the authenticated MyCalendar page first."
    );
  }

  const url = buildMonthwiseUrl(referenceDate, studentId, institutionId, academicSessionId);
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { response, text } = await fetchWithRedirects(fetchImpl, jar, url, {
        method: "POST",
        headers: {
          Referer: `${BASE_URL}/Home/MyCalendar`,
          Origin: BASE_URL,
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      if (!response.ok) {
        const err = new Error(`Month-wise request failed: HTTP ${response.status}`);
        if (attempt < 2 && response.status >= 500) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw err;
      }

      if (!text.includes("cnt-month")) {
        throw new Error(
          "Response did not contain Month-wise calendar HTML. The session may have expired or the response format changed."
        );
      }

      return text;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const isTransient =
        error.name === "TimeoutError" ||
        error.name === "AbortError" ||
        error instanceof TypeError;
      if (attempt < 2 && isTransient) {
        lastError = error;
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw error;
    }
  }

  throw lastError ?? new Error("Month-wise request failed.");
}

async function authenticatePortal(
  email: string,
  password: string,
  fetchImpl: FetchLike = fetch
): Promise<{ jar: CookieJar; sid: number }> {
  const jar = new CookieJar();

  // Step 1: Load login form and collect anti-forgery token & cookies.
  const loginPage = await fetchWithRedirects(fetchImpl, jar, LOGIN_URL, {
    method: "GET",
  });

  if (!loginPage.response.ok) {
    throw new Error(`Portal login page unavailable: HTTP ${loginPage.response.status}`);
  }

  const $ = cheerio.load(loginPage.text);
  const form = $("#loginForm");
  const formData = new URLSearchParams();

  // Preserve hidden fields (including __RequestVerificationToken) from the real form.
  const inputs = (form.length > 0 ? form : $("form").first()).find("input").toArray();
  for (const el of inputs) {
    const name = $(el).attr("name");
    const type = ($(el).attr("type") ?? "").toLowerCase();
    if (!name || type === "submit" || type === "button" || type === "checkbox") continue;
    formData.set(name, $(el).attr("value") ?? "");
  }

  formData.set("Email", email);
  formData.set("Password", password);

  // Step 2: Submit credentials to /User/Login.
  const loginSubmit = await fetchWithRedirects(fetchImpl, jar, LOGIN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: LOGIN_URL,
      Origin: BASE_URL,
    },
    body: formData.toString(),
  });

  if (!loginSubmit.finalUrl.includes(DASHBOARD_URL_PART)) {
    throw new Error(
      "Scheduler login failed or requires manual verification. Check credentials or portal availability."
    );
  }

  // Step 3: Load MyCalendar and extract STU_Id.
  const calendarPage = await fetchWithRedirects(
    fetchImpl,
    jar,
    `${BASE_URL}/Home/MyCalendar`,
    { method: "GET", headers: { Referer: loginSubmit.finalUrl } }
  );

  if (!calendarPage.response.ok) {
    throw new Error(`MyCalendar page failed: HTTP ${calendarPage.response.status}`);
  }

  const sid = extractStudentId(calendarPage.text);
  return { jar, sid };
}

/** Verify scheduler login and return student ID (fast check for /api/login). */
export async function verifyPortalCredentials(
  email: string,
  password: string,
  fetchImpl: FetchLike = fetch
): Promise<{ sid: number }> {
  const { sid } = await authenticatePortal(email, password, fetchImpl);
  return { sid };
}

/** Log in, fetch current and next 2 IST months, and parse all schedule events. */
export async function extractPortalSchedule(
  email: string,
  password: string,
  fetchImpl: FetchLike = fetch
): Promise<{ sid: number; events: ScheduleEvent[] }> {
  const { jar, sid } = await authenticatePortal(email, password, fetchImpl);
  const syncMonths = getSyncMonths();
  const events: ScheduleEvent[] = [];

  for (const month of syncMonths) {
    const html = await fetchMonthwiseHtml(
      jar,
      formatIsoDate(month),
      String(sid),
      fetchImpl
    );
    events.push(...parseMonthwiseHtml(html, month));
  }

  return { sid, events };
}
