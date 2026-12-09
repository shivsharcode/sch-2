import * as cheerio from "cheerio";

export type EventType = "LECTURE" | "EXAM";
export type EventStatus = "SCHEDULED" | "CANCELLED";

export interface ScheduleEvent {
  source_key: string;
  event_type: EventType;
  event_date: string; // YYYY-MM-DD
  title: string;
  course_code: string;
  section: string | null;
  session_number: string | null;
  start_time: string; // HH:MM
  end_time: string | null; // null for exams
  status: EventStatus;
  classroom: string | null;
}

const TIME_RE = /^(\d{1,2}:\d{2})/;
const EXAM_RE = /^(\d{1,2}:\d{2})\s*(.*?)\s*-\s*([A-Za-z0-9]+)\s*$/;
const SESSION_RE = /\bS\s*(\d+)\b/i;

const MONTHS_SHORT: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const WEEKDAYS_FMT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_FMT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export interface SimpleDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export function parseIsoDate(iso: string): SimpleDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
  };
}

export function formatIsoDate(d: SimpleDate): string {
  const yyyy = String(d.year).padStart(4, "0");
  const mm = String(d.month).padStart(2, "0");
  const dd = String(d.day).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function addDays(d: SimpleDate, days: number): SimpleDate {
  const utc = Date.UTC(d.year, d.month - 1, d.day + days);
  const dt = new Date(utc);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function diffDays(a: SimpleDate, b: SimpleDate): number {
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((utcA - utcB) / 86_400_000);
}

/** Return current date in Asia/Kolkata (UTC+05:30). */
export function todayInIst(now = new Date()): SimpleDate {
  const istMs = now.getTime() + 330 * 60_000;
  const dt = new Date(istMs);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

/** Format current IST timestamp as YYYY-MM-DDTHH:MM+05:30 (matches Python timespec='minutes'). */
export function nowIstIsoMinutes(now = new Date()): string {
  const istMs = now.getTime() + 330 * 60_000;
  const dt = new Date(istMs);
  const yyyy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const hh = String(dt.getUTCHours()).padStart(2, "0");
  const min = String(dt.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}+05:30`;
}

/** Return [previousMonthFirst, currentMonthFirst, nextMonthFirst] in IST. */
export function getSyncMonths(today?: SimpleDate): [SimpleDate, SimpleDate, SimpleDate] {
  const base = today ?? todayInIst();
  const currentFirst: SimpleDate = { year: base.year, month: base.month, day: 1 };
  const prevLast = addDays(currentFirst, -1);
  const prevFirst: SimpleDate = { year: prevLast.year, month: prevLast.month, day: 1 };
  const nextApprox = addDays(currentFirst, 32);
  const nextFirst: SimpleDate = { year: nextApprox.year, month: nextApprox.month, day: 1 };
  return [prevFirst, currentFirst, nextFirst];
}

export function formatMonthLabel(d: SimpleDate): string {
  return `${MONTHS_FULL[d.month - 1]} ${d.year}`;
}

export function formatPortalDateParam(isoDate: string): string {
  const d = parseIsoDate(isoDate);
  const dt = new Date(Date.UTC(d.year, d.month - 1, d.day));
  const weekday = WEEKDAYS_FMT[dt.getUTCDay()];
  const month = MONTHS_FMT[d.month - 1];
  const day = String(d.day).padStart(2, "0");
  return `${weekday} ${month} ${day} ${d.year}`;
}

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseDateLabel(label: string, referenceDate: SimpleDate): SimpleDate | null {
  const cleaned = normalizeSpace(label);
  const match = /^([A-Za-z]{3})\s+(\d{1,2})$/.exec(cleaned);
  if (!match) return null;

  const month = MONTHS_SHORT[match[1].toLowerCase()];
  const day = Number(match[2]);
  if (!month || day < 1 || day > 31) return null;

  // Validate day against calendar month.
  const check = new Date(Date.UTC(referenceDate.year, month - 1, day));
  if (check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    return null;
  }

  let candidate: SimpleDate = { year: referenceDate.year, month, day };
  if (diffDays(candidate, referenceDate) > 180) {
    candidate = { ...candidate, year: referenceDate.year - 1 };
  } else if (diffDays(referenceDate, candidate) > 180) {
    candidate = { ...candidate, year: referenceDate.year + 1 };
  }
  return candidate;
}

function addMinutesToTime(start: string, minutesToAdd: number): string {
  const [hStr, mStr] = start.split(":");
  const total = Number(hStr) * 60 + Number(mStr) + minutesToAdd;
  const hh = Math.floor((total / 60) % 24);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseCourseParts(
  $: cheerio.CheerioAPI,
  courseEl: cheerio.Cheerio<any>
): { section: string | null; code: string | null; sessionNumber: string | null } {
  const sessionEl = courseEl.find("span").first();
  let sessionNumber: string | null = null;
  if (sessionEl.length > 0) {
    const match = SESSION_RE.exec(normalizeSpace(sessionEl.text()));
    if (match) {
      sessionNumber = match[1];
    }
  }

  const clone = courseEl.clone();
  clone.find("span").remove();
  const text = normalizeSpace(clone.text());
  const match = /([A-Za-z0-9]+(?:\s+[A-Za-z0-9]+)?)\s*-\s*([A-Za-z0-9]+)\s*$/.exec(text);
  if (!match) {
    return { section: null, code: null, sessionNumber };
  }
  return {
    section: match[1].trim(),
    code: match[2].trim(),
    sessionNumber,
  };
}

function parseExam(
  $: cheerio.CheerioAPI,
  block: cheerio.Cheerio<any>,
  eventDate: SimpleDate,
  sectionHint: string | null
): ScheduleEvent | null {
  const clone = block.clone();
  clone.find(".blink").remove();
  const text = normalizeSpace(clone.text());
  const match = EXAM_RE.exec(text);
  if (!match) return null;

  const [, start, sectionText, code] = match;
  const section = sectionText.trim() || sectionHint;
  const title = block.attr("title") || `${code} Examination`;
  const isoDate = formatIsoDate(eventDate);
  const key = `EXAM|${isoDate}|${start}|${section ?? ""}|${code}`;

  return {
    source_key: key,
    event_type: "EXAM",
    event_date: isoDate,
    title,
    course_code: code,
    section,
    session_number: null,
    start_time: start,
    end_time: null,
    status: "SCHEDULED",
    classroom: null,
  };
}

/**
 * Parse IIM Amritsar Scheduler's Month-wise HTML response for the requested month only.
 */
export function parseMonthwiseHtml(
  html: string,
  referenceDateInput: SimpleDate | string
): ScheduleEvent[] {
  const referenceDate =
    typeof referenceDateInput === "string"
      ? parseIsoDate(referenceDateInput)
      : referenceDateInput;

  const $ = cheerio.load(html);
  const cells = $(".cnt-month").toArray();
  if (cells.length === 0) {
    throw new Error("No .cnt-month calendar cells found; response format may have changed.");
  }

  const monthFirst: SimpleDate = {
    year: referenceDate.year,
    month: referenceDate.month,
    day: 1,
  };

  let firstDayIndex: number | null = null;
  for (let i = 0; i < cells.length; i++) {
    const labelEl = $(cells[i]).find(".date").first();
    if (labelEl.length === 0) continue;

    const label = normalizeSpace(labelEl.text());
    const parsed = parseDateLabel(label, referenceDate);
    if (
      parsed &&
      parsed.year === monthFirst.year &&
      parsed.month === monthFirst.month &&
      parsed.day === monthFirst.day
    ) {
      firstDayIndex = i;
      break;
    }

    const numbers = label.match(/\d{1,2}/g);
    if (numbers && Number(numbers[numbers.length - 1]) === 1) {
      firstDayIndex = i;
      break;
    }
  }

  if (firstDayIndex === null) {
    throw new Error(
      "Could not locate day 1 in the Month-wise calendar. Inspect the .date labels in the HTML response."
    );
  }

  const events: ScheduleEvent[] = [];

  for (let index = 0; index < cells.length; index++) {
    const eventDate = addDays(monthFirst, index - firstDayIndex);
    if (eventDate.month !== referenceDate.month) {
      continue;
    }

    const blocks = $(cells[index]).find(".cnt-month-cell > div").toArray();
    for (const rawBlock of blocks) {
      const block = $(rawBlock);
      if (block.hasClass("smallfont")) {
        const exam = parseExam($, block, eventDate, null);
        if (exam) events.push(exam);
        continue;
      }

      const timeEl = block.find(".time").first();
      const courseEl = block.find(".course").first();
      if (timeEl.length === 0 || courseEl.length === 0) continue;

      const start = normalizeSpace(timeEl.text());
      if (!TIME_RE.test(start)) continue;

      const { section, code, sessionNumber } = parseCourseParts($, courseEl);
      if (!code) continue;

      const title = block.attr("title") || code;
      const end = addMinutesToTime(start, 75);
      const status: EventStatus = block.hasClass("cancelled") ? "CANCELLED" : "SCHEDULED";
      const isoDate = formatIsoDate(eventDate);
      const key = `LECTURE|${isoDate}|${start}|${section ?? ""}|${code}|${sessionNumber ?? ""}`;

      events.push({
        source_key: key,
        event_type: "LECTURE",
        event_date: isoDate,
        title,
        course_code: code,
        section,
        session_number: sessionNumber,
        start_time: start,
        end_time: end,
        status,
        classroom: null,
      });
    }
  }

  return events.sort((a, b) => {
    return (
      a.event_date.localeCompare(b.event_date) ||
      a.start_time.localeCompare(b.start_time) ||
      a.event_type.localeCompare(b.event_type) ||
      a.course_code.localeCompare(b.course_code)
    );
  });
}
