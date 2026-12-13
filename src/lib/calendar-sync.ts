import crypto from "node:crypto";
import { decryptField, encryptField } from "./crypto";
import { getAccount, updateAccount } from "./db";
import {
  createGoogleCalendarClient,
  refreshGoogleTokenIfNeeded,
  type CalendarClient,
  type GoogleCalendarEventPayload,
  type RemoteCalendarEvent,
} from "./google";
import { extractPortalSchedule } from "./portal";
import { nowIstIsoMinutes, type ScheduleEvent } from "./schedule-parser";

export const TIME_ZONE = "Asia/Kolkata";
export const WEB_CALENDAR_NAME = "IIM Amritsar – Academic Schedule (Web)";

export interface SyncCounts {
  create: number;
  update: number;
  delete: number;
  unchanged: number;
}

/**
 * Identity remains stable if a class is moved to another date/time.
 */
export function stableIdentity(event: Pick<
  ScheduleEvent,
  "event_type" | "course_code" | "section" | "session_number" | "title" | "event_date" | "start_time"
>): string {
  const eventType = (event.event_type ?? "").toUpperCase();
  const code = (event.course_code ?? "").trim();
  const section = (event.section ?? "").trim();
  const session = (event.session_number ?? "").trim();

  if (eventType === "LECTURE" && session) {
    return `LECTURE|${code}|${section}|S${session}`;
  }
  if (eventType === "EXAM") {
    return [
      "EXAM",
      code,
      section,
      (event.title ?? "").trim(),
      event.event_date ?? "",
      event.start_time ?? "",
    ].join("|");
  }

  return [
    eventType,
    code,
    section,
    event.event_date ?? "",
    event.start_time ?? "",
    (event.title ?? "").trim(),
  ].join("|");
}

function toIstDateTime(eventDate: string, hhmm: string): string {
  const [hStr, mStr] = hhmm.trim().split(":");
  const hh = String(Number(hStr)).padStart(2, "0");
  const mm = String(Number(mStr)).padStart(2, "0");
  return `${eventDate}T${hh}:${mm}:00+05:30`;
}

function addMinutesIstDateTime(eventDate: string, hhmm: string, addMinutes: number): string {
  const [hStr, mStr] = hhmm.trim().split(":");
  const [y, m, d] = eventDate.split("-").map(Number);
  const startUtcMs = Date.UTC(y, m - 1, d, Number(hStr), Number(mStr)) - 330 * 60_000;
  const endIst = new Date(startUtcMs + addMinutes * 60_000 + 330 * 60_000);
  const yyyy = String(endIst.getUTCFullYear()).padStart(4, "0");
  const mm = String(endIst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(endIst.getUTCDate()).padStart(2, "0");
  const hh = String(endIst.getUTCHours()).padStart(2, "0");
  const min = String(endIst.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:00+05:30`;
}

export function buildGoogleEvent(event: ScheduleEvent): GoogleCalendarEventPayload {
  const eventType = event.event_type.toUpperCase();
  const code = (event.course_code ?? "").trim();
  const rawTitle = (event.title || code || "Academic event").trim();
  const summary = eventType === "EXAM" ? `ET-${code}`.trim() : `${rawTitle} — ${code}`;

  const descriptionParts = [
    "Source: IIM Amritsar Scheduler (Month-wise calendar)",
    `Type: ${eventType}`,
    `Course/code: ${event.course_code ?? ""}`,
    `Section: ${event.section || "Not specified"}`,
  ];

  if (event.session_number) {
    descriptionParts.push(`Session: S${event.session_number}`);
  }
  if (event.classroom) {
    descriptionParts.push(`Classroom: ${event.classroom}`);
  }

  const startDateTime = toIstDateTime(event.event_date, event.start_time);
  let endDateTime: string;
  let description = descriptionParts.join("\n");

  if (eventType === "EXAM") {
    endDateTime = addMinutesIstDateTime(event.event_date, event.start_time, 150);
    description +=
      "\nEnd time: Not specified by the scheduler. " +
      "A default duration of 150 minutes has been assumed " +
      "for calendar display purposes. " +
      "Please verify the actual examination duration.";
  } else {
    const endText = (event.end_time ?? "").trim();
    if (!endText) {
      throw new Error(`Lecture has no end_time: ${JSON.stringify(event)}`);
    }
    endDateTime = toIstDateTime(event.event_date, endText);
  }

  return {
    summary,
    description,
    start: { dateTime: startDateTime, timeZone: TIME_ZONE },
    end: { dateTime: endDateTime, timeZone: TIME_ZONE },
    extendedProperties: {
      private: {
        iimSourceKey: stableIdentity(event),
      },
    },
  };
}

function payloadsEqual(a: GoogleCalendarEventPayload, b: GoogleCalendarEventPayload): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function remoteMatchesPayload(
  old: RemoteCalendarEvent,
  payload: GoogleCalendarEventPayload
): boolean {
  if ((old.summary ?? "") !== payload.summary) return false;
  if ((old.description ?? "") !== payload.description) return false;

  const oldStart = old.start?.dateTime ? Date.parse(old.start.dateTime) : NaN;
  const newStart = Date.parse(payload.start.dateTime);
  const oldEnd = old.end?.dateTime ? Date.parse(old.end.dateTime) : NaN;
  const newEnd = Date.parse(payload.end.dateTime);

  return oldStart === newStart && oldEnd === newEnd;
}

async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency = 2
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;

  async function worker(workerIndex: number): Promise<void> {
    if (workerIndex > 0) {
      await new Promise((r) => setTimeout(r, workerIndex * 60));
    }
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await tasks[idx]();
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, tasks.length) },
    (_, i) => worker(i)
  );
  await Promise.all(workers);
  return results;
}

/**
 * Only manage events owned by this app and scheduler identity.
 */
export async function reconcile(
  client: CalendarClient,
  calendarId: string,
  sid: number,
  events: ScheduleEvent[]
): Promise<SyncCounts> {
  const owner = crypto.createHash("sha256").update(String(sid), "utf8").digest("hex");
  const desired = new Map<string, GoogleCalendarEventPayload>();

  for (const event of events) {
    if (event.status === "CANCELLED") {
      continue;
    }
    const key = stableIdentity(event);
    const payload = buildGoogleEvent(event);
    payload.extendedProperties.private.iimWebOwner = owner;

    const existingDesired = desired.get(key);
    if (existingDesired && !payloadsEqual(existingDesired, payload)) {
      throw new Error("Ambiguous source identity; synchronization stopped");
    }
    desired.set(key, payload);
  }

  const remoteItems = await client.listOwnedEvents(calendarId, owner);
  const remote = new Map<string, RemoteCalendarEvent[]>();
  for (const item of remoteItems) {
    const key = item.extendedProperties?.private?.iimSourceKey;
    if (key) {
      const list = remote.get(key) ?? [];
      list.push(item);
      remote.set(key, list);
    }
  }

  const counts: SyncCounts = { create: 0, update: 0, delete: 0, unchanged: 0 };
  const operations: Array<() => Promise<void>> = [];

  for (const [key, payload] of desired.entries()) {
    const existing = remote.get(key) ?? [];
    remote.delete(key);

    if (existing.length > 0) {
      const [old, ...duplicates] = existing;
      if (remoteMatchesPayload(old, payload)) {
        counts.unchanged += 1;
      } else {
        counts.update += 1;
        operations.push(() => client.updateEvent(calendarId, old.id, payload));
      }
      for (const duplicate of duplicates) {
        counts.delete += 1;
        operations.push(() => client.deleteEvent(calendarId, duplicate.id));
      }
    } else {
      counts.create += 1;
      operations.push(() => client.insertEvent(calendarId, payload));
    }
  }

  // Explicit cancellations only; missing records may reflect incomplete portal data.
  const cancelledKeys = new Set<string>();
  for (const event of events) {
    if (event.status === "CANCELLED") {
      const key = stableIdentity(event);
      if (!desired.has(key)) {
        cancelledKeys.add(key);
      }
    }
  }

  for (const key of cancelledKeys) {
    const existing = remote.get(key) ?? [];
    for (const old of existing) {
      counts.delete += 1;
      operations.push(() => client.deleteEvent(calendarId, old.id));
    }
  }

  await runWithConcurrency(operations, 2);
  return counts;
}

/**
 * Execute a complete portal extraction and Google Calendar reconciliation for one account.
 */
export async function runAccountSync(
  uid: string,
  originFallback?: string
): Promise<{ status: string; counts?: SyncCounts; lastSync?: string }> {
  const row = await getAccount(uid);
  if (!row || !row.token) {
    throw new Error("Account not connected to Google Calendar.");
  }

  await updateAccount(uid, { status: "Synchronizing" });

  let stage = "decrypt";
  try {
    const email = decryptField(row.email);
    const password = decryptField(row.password);

    stage = "portal extract";
    const { sid, events } = await extractPortalSchedule(email, password);
    if (sid !== row.sid) {
      throw new Error("Scheduler identity changed");
    }

    stage = "Google token";
    const { accessToken, updatedTokenJson } = await refreshGoogleTokenIfNeeded(
      decryptField(row.token),
      originFallback
    );
    if (updatedTokenJson) {
      await updateAccount(uid, { token: encryptField(updatedTokenJson) });
    }

    const client = createGoogleCalendarClient(accessToken);
    let calendarId = row.calendar;
    if (!calendarId) {
      stage = "calendar create";
      calendarId = await client.createCalendar(WEB_CALENDAR_NAME, TIME_ZONE);
      await updateAccount(uid, { calendar: calendarId });
    }

    stage = "calendar sync";
    const counts = await reconcile(client, calendarId, sid, events);
    const lastSync = nowIstIsoMinutes();
    await updateAccount(uid, {
      status: "Synced",
      last_sync: lastSync,
      counts: JSON.stringify(counts),
    });

    return { status: "Synced", counts, lastSync };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[sync] failed at stage="${stage}" sid=${row.sid}: ${message}`);
    const failureStatus = `Sync failed (${stage}) — retry or reconnect account`;
    await updateAccount(uid, {
      status: failureStatus,
    });
    return { status: failureStatus };
  }
}
