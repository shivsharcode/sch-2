import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatIsoDate,
  getSyncMonths,
  parseMonthwiseHtml,
} from "../src/lib/schedule-parser";

const sampleHtml = fs.readFileSync(
  path.join(__dirname, "fixtures", "sample_monthwise.html"),
  "utf8"
);

describe("schedule-parser", () => {
  it("extracts expected total records for requested month only", () => {
    const events = parseMonthwiseHtml(sampleHtml, { year: 2026, month: 12, day: 1 });
    expect(events).toHaveLength(3);
  });

  it("extracts lecture details accurately", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    const lecture = events.find((e) => e.course_code === "AMM");
    expect(lecture).toBeDefined();
    expect(lecture?.event_type).toBe("LECTURE");
    expect(lecture?.title).toBe("Marketing Management");
    expect(lecture?.section).toBe("T2 B");
    expect(lecture?.session_number).toBe("14");
    expect(lecture?.event_date).toBe("2026-12-01");
    expect(lecture?.start_time).toBe("09:30");
    expect(lecture?.end_time).toBe("10:45");
    expect(lecture?.status).toBe("SCHEDULED");
  });

  it("extracts cancelled lecture", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    const cancelled = events.find((e) => e.course_code === "OM");
    expect(cancelled?.status).toBe("CANCELLED");
    expect(cancelled?.event_date).toBe("2026-12-02");
  });

  it("extracts exam without end time", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    const exam = events.find((e) => e.event_type === "EXAM");
    expect(exam?.course_code).toBe("FOM");
    expect(exam?.start_time).toBe("09:30");
    expect(exam?.event_date).toBe("2026-12-03");
    expect(exam?.end_time).toBeNull();
  });

  it("excludes events outside the requested month", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    expect(events.every((e) => e.event_date.startsWith("2026-12"))).toBe(true);
  });

  it("does not shift dates using .todayM marker", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    expect(events.map((e) => e.event_date)).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
  });

  it("keeps classroom null", () => {
    const events = parseMonthwiseHtml(sampleHtml, "2026-12-01");
    expect(events.every((e) => e.classroom === null)).toBe(true);
  });

  it("supports numeric-only day labels", () => {
    const numericHtml = `
      <div class="cnt-month">
        <div class="date">30</div>
        <div class="cnt-month-cell"></div>
      </div>
      <div class="cnt-month">
        <div class="date">1</div>
        <div class="cnt-month-cell">
          <div title="Strategy">
            <div class="time">14:00</div>
            <div class="course">T2 A - STR <span>S3</span></div>
          </div>
        </div>
      </div>
    `;
    const events = parseMonthwiseHtml(numericHtml, "2026-12-01");
    expect(events).toHaveLength(1);
    expect(events[0].event_date).toBe("2026-12-01");
    expect(events[0].end_time).toBe("15:15");
  });

  it("throws on invalid HTML or missing day 1", () => {
    expect(() => parseMonthwiseHtml("<html>Invalid</html>", "2026-12-01")).toThrow();
    expect(() =>
      parseMonthwiseHtml(
        '<div class="cnt-month"><div class="date">Dec 5</div></div>',
        "2026-12-01"
      )
    ).toThrow();
  });

  it("computes current plus next 2 sync months across year boundaries", () => {
    const decMonths = getSyncMonths({ year: 2026, month: 12, day: 15 }).map(formatIsoDate);
    expect(decMonths).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);

    const janMonths = getSyncMonths({ year: 2027, month: 1, day: 15 }).map(formatIsoDate);
    expect(janMonths).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
  });
});
