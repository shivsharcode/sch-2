import { describe, expect, it, vi } from "vitest";
import {
  buildGoogleEvent,
  reconcile,
  stableIdentity,
} from "../src/lib/calendar-sync";
import type { CalendarClient } from "../src/lib/google";
import type { ScheduleEvent } from "../src/lib/schedule-parser";

function makeLecture(overrides: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    source_key: "TEST-LECTURE",
    event_type: "LECTURE",
    event_date: "2026-12-01",
    title: "Marketing Management",
    course_code: "AMM",
    section: "T2 B",
    session_number: "14",
    start_time: "09:30",
    end_time: "10:45",
    status: "SCHEDULED",
    classroom: null,
    ...overrides,
  };
}

function makeExam(overrides: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    source_key: "TEST-EXAM",
    event_type: "EXAM",
    event_date: "2026-12-20",
    title: "ET Exam",
    course_code: "FOM",
    section: "T2 B",
    session_number: null,
    start_time: "09:30",
    end_time: null,
    status: "SCHEDULED",
    classroom: null,
    ...overrides,
  };
}

describe("calendar-sync", () => {
  it("builds 75-minute lecture payloads in Asia/Kolkata", () => {
    const payload = buildGoogleEvent(makeLecture());
    expect(payload.start).toEqual({
      dateTime: "2026-12-01T09:30:00+05:30",
      timeZone: "Asia/Kolkata",
    });
    expect(payload.end).toEqual({
      dateTime: "2026-12-01T10:45:00+05:30",
      timeZone: "Asia/Kolkata",
    });
    expect(payload.summary).toBe("Marketing Management — AMM");
  });

  it("builds 60-minute placeholder exam payloads", () => {
    const payload = buildGoogleEvent(makeExam());
    expect(payload.summary).toBe("ET-FOM");
    expect(payload.start.dateTime).toBe("2026-12-20T09:30:00+05:30");
    expect(payload.end.dateTime).toBe("2026-12-20T10:30:00+05:30");
    expect(payload.description).toContain("default duration of 60 minutes");
  });

  it("keeps lecture identity stable across reschedules", () => {
    const original = makeLecture();
    const rescheduled = makeLecture({
      event_date: "2026-12-05",
      start_time: "14:00",
      end_time: "15:15",
    });
    expect(stableIdentity(rescheduled)).toBe(stableIdentity(original));
    expect(stableIdentity(makeLecture({ session_number: "15" }))).not.toBe(
      stableIdentity(original)
    );
  });

  it("creates, updates, skips unchanged, and deletes cancelled events", async () => {
    const lecture = makeLecture();
    const client: CalendarClient = {
      createCalendar: vi.fn(async () => "cal-1"),
      listOwnedEvents: vi.fn(async () => []),
      insertEvent: vi.fn(async () => {}),
      updateEvent: vi.fn(async () => {}),
      deleteEvent: vi.fn(async () => {}),
    };

    const createRes = await reconcile(client, "cal-1", 123, [lecture]);
    expect(createRes).toEqual({ create: 1, update: 0, delete: 0, unchanged: 0 });
    expect(client.insertEvent).toHaveBeenCalledTimes(1);

    // Unchanged check
    const payload = buildGoogleEvent(lecture);
    vi.mocked(client.listOwnedEvents).mockResolvedValueOnce([
      {
        id: "evt-1",
        summary: payload.summary,
        description: payload.description,
        start: payload.start,
        end: payload.end,
        extendedProperties: {
          private: { iimSourceKey: stableIdentity(lecture) },
        },
      },
    ]);
    const unchangedRes = await reconcile(client, "cal-1", 123, [lecture]);
    expect(unchangedRes).toEqual({ create: 0, update: 0, delete: 0, unchanged: 1 });

    // Cancelled check
    vi.mocked(client.listOwnedEvents).mockResolvedValueOnce([
      {
        id: "evt-1",
        extendedProperties: {
          private: { iimSourceKey: stableIdentity(lecture) },
        },
      },
    ]);
    const cancelRes = await reconcile(client, "cal-1", 123, [
      makeLecture({ status: "CANCELLED" }),
    ]);
    expect(cancelRes).toEqual({ create: 0, update: 0, delete: 1, unchanged: 0 });
    expect(client.deleteEvent).toHaveBeenCalledWith("cal-1", "evt-1");
  });

  it("aborts on ambiguous active source identity", async () => {
    const client: CalendarClient = {
      createCalendar: vi.fn(async () => "cal-1"),
      listOwnedEvents: vi.fn(async () => []),
      insertEvent: vi.fn(async () => {}),
      updateEvent: vi.fn(async () => {}),
      deleteEvent: vi.fn(async () => {}),
    };
    const e1 = makeLecture({ start_time: "09:30", end_time: "10:45" });
    const e2 = makeLecture({ start_time: "11:00", end_time: "12:15" });
    await expect(reconcile(client, "cal-1", 123, [e1, e2])).rejects.toThrow(
      /Ambiguous source identity/
    );
  });
});
