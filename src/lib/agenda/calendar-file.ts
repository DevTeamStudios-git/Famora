// Reads calendars exported by Google, Apple, Outlook or Tempo (.ics, .csv).
// Event ends are exclusive here, also for all-day events.

export type ImportedEvent = {
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  isPrivate: boolean;
  timeZone: string;
  recurrenceRule: string | null;
};
export type ImportProblem =
  | "row"
  | "untitled"
  | "date"
  | "repeat"
  | "exception"
  | "guests"
  | "alarms";
export type ImportResult = {
  events: ImportedEvent[];
  /** What was left out, and how many times. */
  problems: Partial<Record<ImportProblem, number>>;
};

export const MAX_FILE = 5_000_000;
type Civil = [y: number, m: number, d: number, h?: number, min?: number, s?: number];

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function knownZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return null; // Outlook writes names like "Eastern Standard Time".
  }
}

/** The instant at which a clock in `zone` shows this date and time. */
export function civilToInstant([y, m, d, h = 0, min = 0, s = 0]: Civil, zone: string): Date {
  const wanted = Date.UTC(y, m - 1, d, h, min, s);
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const offsetAt = (instant: number) => {
    const p = Object.fromEntries(
      format.formatToParts(instant).map((part) => [part.type, Number(part.value)]),
    );
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
  };
  // Twice, because the offset may differ at the first guess.
  const guess = wanted - offsetAt(wanted);
  return new Date(wanted - offsetAt(guess));
}

const unescape = (value: string) =>
  value.replace(/\\([nN\\;,])/g, (_, c: string) => (c.toLowerCase() === "n" ? "\n" : c));

type Property = { value: string; params: Record<string, string> };
function property(line: string): [string, Property] | null {
  const match = line.match(/^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^";:]*))*):(.*)$/);
  if (!match) return null;
  const params: Record<string, string> = {};
  for (const [, key, value] of match[2].matchAll(/;([\w-]+)=("[^"]*"|[^";:]*)/g))
    params[key.toUpperCase()] = value.replaceAll('"', "");
  return [match[1].toUpperCase(), { value: match[3], params }];
}

type Moment = { at: Date; allDay: boolean; zone: string };
function moment(entry: Property | undefined, fallback: string): Moment | null {
  const m = entry?.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!entry || !m) return null;
  const civil: Civil = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)];
  const zone = knownZone(entry.params.TZID) ?? fallback;
  return {
    at: civilToInstant(civil, m[7] ? "UTC" : m[4] ? zone : fallback),
    allDay: !m[4],
    zone: m[4] ? zone : fallback,
  };
}

/** ISO 8601 durations as calendars write them: P1D, PT1H30M. */
function durationMs(value: string | undefined): number | null {
  const m = value?.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const [w, d, h, min, s] = m.slice(1).map((n) => Number(n ?? 0));
  return ((((w * 7 + d) * 24 + h) * 60 + min) * 60 + s) * 1000 || null;
}

export function parseIcs(text: string, fallback = localZone()): ImportResult {
  if (text.length > MAX_FILE) throw new Error("Choose a calendar file under 5 MB.");
  const problems: ImportResult["problems"] = {};
  const note = (problem: ImportProblem) => {
    problems[problem] = (problems[problem] ?? 0) + 1;
  };
  const events: ImportedEvent[] = [];
  let current: Map<string, Property> | null = null;
  let nested = 0;
  // A line that starts with a space continues the one before it.
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (/^BEGIN:VEVENT$/i.test(line)) {
      current = new Map();
      nested = 0;
    } else if (!current) continue;
    else if (/^BEGIN:/i.test(line)) {
      if (/VALARM/i.test(line)) note("alarms");
      nested++;
    } else if (/^END:VEVENT$/i.test(line)) {
      const event = commit(current, fallback, note);
      if (event) events.push(event);
      current = null;
    } else if (/^END:/i.test(line)) nested--;
    else if (!nested) {
      const entry = property(line);
      if (!entry) continue;
      if (entry[0] === "ATTENDEE" && !current.has("ATTENDEE")) note("guests");
      if (!current.has(entry[0])) current.set(...entry);
    }
  }
  return { events, problems };
}

function commit(
  props: Map<string, Property>,
  fallback: string,
  note: (problem: ImportProblem) => void,
): ImportedEvent | null {
  const text = (name: string) => unescape(props.get(name)?.value ?? "").trim();
  if (text("STATUS").toUpperCase() === "CANCELLED") return null;
  const title = text("SUMMARY");
  if (!title) {
    note("untitled");
    return null;
  }
  const start = moment(props.get("DTSTART"), fallback);
  if (!start) {
    note("date");
    return null;
  }
  const usual = start.allDay ? 24 : 1;
  const end =
    moment(props.get("DTEND"), fallback)?.at ??
    new Date(
      start.at.getTime() +
        (durationMs(props.get("DURATION")?.value) ?? usual * 3_600_000),
    );
  let rule = props.get("RRULE")?.value ?? null;
  if (rule && !/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;|$)/.test(rule)) {
    note("repeat");
    rule = null;
  }
  if (rule && props.has("EXDATE")) note("exception");
  return {
    title: title.slice(0, 200),
    description: text("DESCRIPTION").slice(0, 5000) || null,
    location: text("LOCATION").slice(0, 500) || null,
    startAt: start.at.toISOString(),
    endAt: (end > start.at
      ? end
      : new Date(start.at.getTime() + usual * 3_600_000)
    ).toISOString(),
    allDay: start.allDay,
    isPrivate: /^(PRIVATE|CONFIDENTIAL)$/i.test(text("CLASS")),
    timeZone: start.zone,
    recurrenceRule: rule,
  };
}

function rowsOf(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(field);
      field = "";
    } else if (c === "\n" && !quoted) endRow();
    else if (c !== "\r" || quoted) field += c;
  }
  endRow();
  return rows;
}
function csvDate(value: string): Civil | null {
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const [y, m, d] = iso ? iso.slice(1).map(Number) : us ? [+us[3], +us[1], +us[2]] : [];
  return y && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? [y, m, d] : null;
}
function csvTime(value: string): [number, number] | null {
  const m = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i);
  if (!m) return null;
  const hour = m[3] ? (+m[1] % 12) + (/P/i.test(m[3]) ? 12 : 0) : +m[1];
  return hour < 24 && +m[2] < 60 ? [hour, +m[2]] : null;
}

/** Google Calendar's CSV columns. */
export function parseCsv(text: string, zone = localZone()): ImportResult {
  if (text.length > MAX_FILE) throw new Error("Choose a calendar file under 5 MB.");
  const [head = [], ...rows] = rowsOf(text.replace(/^\uFEFF/, ""));
  const columns = head.map((name) => name.trim().toLowerCase());
  if (!columns.includes("subject") || !columns.includes("start date"))
    throw new Error("The CSV file needs Subject and Start Date columns.");
  const events: ImportedEvent[] = [];
  let skipped = 0;
  for (const row of rows) {
    const get = (name: string) => row[columns.indexOf(name)]?.trim() ?? "";
    const title = get("subject");
    const first = csvDate(get("start date"));
    const last = csvDate(get("end date") || get("start date"));
    const allDay = /^true$/i.test(get("all day event")) || !get("start time");
    const from: [number, number] | null = allDay ? [0, 0] : csvTime(get("start time"));
    if (!title || !first || !last || !from) {
      skipped++;
      continue;
    }
    const start = civilToInstant([first[0], first[1], first[2], ...from], zone);
    const until = csvTime(get("end time"));
    const end = allDay
      ? civilToInstant([last[0], last[1], last[2] + 1], zone)
      : until
        ? civilToInstant([last[0], last[1], last[2], ...until], zone)
        : new Date(start.getTime() + 3_600_000);
    if (end <= start) {
      skipped++;
      continue;
    }
    events.push({
      title: title.slice(0, 200),
      description: get("description").slice(0, 5000) || null,
      location: get("location").slice(0, 500) || null,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      allDay,
      isPrivate: /^true$/i.test(get("private")),
      timeZone: zone,
      recurrenceRule: null,
    });
  }
  return { events, problems: skipped ? { row: skipped } : {} };
}
