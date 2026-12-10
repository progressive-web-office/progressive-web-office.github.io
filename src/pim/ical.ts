/**
 * CAL-003: iCalendar (RFC 5545) events read and written — the format of
 * calendar files (.ics) and of CalDAV servers. In memory, times are the
 * user's local wall time (`2026-10-05T09:00`), or a day (`2026-10-05`)
 * for an event of whole days; times given in UTC or in a time zone are
 * converted to it, the zone kept as the event's (CAL-010). Notes keep them
 * in UTC (CAL-008).
 */
import { isZone, userZone, wallTime, wallToUtc, zoneOffset, zonedToUtc } from './time';

export interface CalEvent {
  uid: string;
  title: string;
  /** `YYYY-MM-DD` (whole days) or `YYYY-MM-DDTHH:mm` (local time). */
  start: string;
  /** Exclusive for whole days (the day after the last one), as iCalendar has it. */
  end?: string;
  allDay: boolean;
  location?: string;
  description?: string;
  /** People invited: their names (or e-mail addresses). */
  attendees?: string[];
  categories?: string[];
  /** RRULE, as written: `FREQ=WEEKLY;BYDAY=MO,WE`. */
  recurrence?: string;
  /** Occurrences left out, as `start` is written. */
  exceptions?: string[];
  url?: string;
  /** NOTIF-001: reminders, in minutes before the start (VALARM). */
  reminders?: number[];
  /** CAL-008, CAL-010: the time zone the event was entered in (IANA name); its repetitions follow it. */
  timeZone?: string;
  /** CAL-009: occurrences moved on their own (RECURRENCE-ID): the start they replace, their start and end. */
  moved?: MovedOccurrence[];
}

export interface MovedOccurrence {
  from: string;
  start: string;
  end?: string;
}

/** The minutes before the start of an alarm's trigger (`-PT10M`, `-P1D`, `PT0S`); undefined after the start or not relative. */
export function alarmMinutes(trigger: string): number | undefined {
  const m = /^(-|\+)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(trigger.trim());
  if (!m) return undefined;
  const minutes = Number(m[2] ?? 0) * 10080 + Number(m[3] ?? 0) * 1440 + Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0) + Math.floor(Number(m[6] ?? 0) / 60);
  return m[1] === '-' || minutes === 0 ? minutes : undefined;
}

const trigger = (minutes: number): string => (minutes === 0 ? 'PT0S' : minutes % 1440 === 0 ? `-P${minutes / 1440}D` : minutes % 60 === 0 ? `-PT${minutes / 60}H` : `-PT${minutes}M`);

// --- lines ---------------------------------------------------------------------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Content lines: unfolded (RFC 5545 §3.1), split into name, parameters and value. */
export function contentLines(text: string): Prop[] {
  const out: Prop[] = [];
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    // The value starts at the first ':' outside a quoted parameter.
    let quoted = false;
    let colon = -1;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ':' && !quoted) {
        colon = i;
        break;
      }
    }
    if (colon < 0) continue;
    const [name, ...params] = line.slice(0, colon).match(/(?:[^;"]|"[^"]*")+/g) ?? [''];
    const record: Record<string, string> = {};
    for (const p of params) {
      const eq = p.indexOf('=');
      if (eq > 0) record[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    out.push({ name: name!.toUpperCase(), params: record, value: line.slice(colon + 1) });
  }
  return out;
}

/** A TEXT value (§3.3.11): \\n, \\, \\; \\\\ unescaped. */
export const unescapeText = (s: string): string => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
export const escapeText = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** A line folded at 75 octets (§3.1), continuation lines starting with a space. */
export function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

// --- dates ---------------------------------------------------------------------

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const localIso = (d: Date): string => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** A DATE or DATE-TIME value as the event keeps it: a day, or a local time. */
export function readDate(value: string, params: Record<string, string> = {}): { value: string; allDay: boolean } | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || params.VALUE === 'DATE') return { value: `${y}-${mo}-${d}`, allDay: true };
  const n = (x: string | undefined): number => Number(x ?? 0);
  if (z) return { value: localIso(new Date(Date.UTC(n(y), n(mo) - 1, n(d), n(h), n(mi), n(s)))), allDay: false };
  if (params.TZID) return { value: localIso(new Date(zonedToUtc(n(y), n(mo), n(d), n(h), n(mi), n(s), params.TZID))), allDay: false };
  // Floating: the same wall time wherever one is.
  return { value: `${y}-${mo}-${d}T${h}:${mi}`, allDay: false };
}

/**
 * A day or a local time as iCalendar writes it: a DATE, a DATE-TIME in UTC,
 * or the wall time of `zone` with its TZID (CAL-010).
 */
export function writeDate(value: string, zone?: string): { params: string; value: string } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { params: ';VALUE=DATE', value: value.replace(/-/g, '') };
  const d = new Date(value);
  if (zone) {
    const wall = wallTime(d.getTime(), zone);
    return { params: `;TZID=${zone}`, value: `${wall.replace(/[-:]/g, '')}00` };
  }
  return { params: '', value: `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z` };
}

/** The zone a repeating timed event is written in; others are written in UTC. */
const zoneOfWrite = (e: CalEvent): string | undefined => (!e.allDay && e.recurrence && e.timeZone && !/^(Etc\/)?(UTC|GMT|Zulu)$/i.test(e.timeZone) && isZone(e.timeZone) ? e.timeZone : undefined);

// --- events --------------------------------------------------------------------

/** The events (VEVENT) of an iCalendar text; the others components are left out. */
export function readCalendar(text: string): CalEvent[] {
  const events: CalEvent[] = [];
  /** CAL-009: occurrences of their own (RECURRENCE-ID), joined to their event at the end. */
  const overrides: { uid: string; from: string; start: string; end?: string; cancelled: boolean }[] = [];
  let current: (Partial<CalEvent> & { recurrenceId?: string; cancelled?: boolean }) | undefined;
  let depth = 0;
  for (const p of contentLines(text)) {
    if (p.name === 'BEGIN') {
      if (p.value.toUpperCase() === 'VEVENT' && depth === 0) current = { allDay: false };
      else if (current) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (depth > 0) depth--;
      else if (current && p.value.toUpperCase() === 'VEVENT') {
        if (current.recurrenceId && current.uid) overrides.push({ uid: current.uid, from: current.recurrenceId, start: current.start ?? current.recurrenceId, ...(current.end ? { end: current.end } : {}), cancelled: !!current.cancelled });
        else if (current.start) events.push({ uid: current.uid ?? crypto.randomUUID(), title: current.title ?? '', allDay: !!current.allDay, ...(current as object), start: current.start } as CalEvent);
        current = undefined;
      }
      continue;
    }
    // The properties of an alarm (VALARM) are not the event's; its trigger is a reminder (NOTIF-001).
    if (current && depth === 1 && p.name === 'TRIGGER' && !/DATE-TIME/i.test(p.params.VALUE ?? '') && !/END/i.test(p.params.RELATED ?? '')) {
      const m = alarmMinutes(p.value);
      if (m !== undefined && !(current.reminders ??= []).includes(m)) current.reminders.push(m);
    }
    if (!current || depth > 0) continue;
    const text = unescapeText(p.value);
    switch (p.name) {
      case 'UID':
        current.uid = p.value;
        break;
      case 'SUMMARY':
        current.title = text;
        break;
      case 'DTSTART': {
        const d = readDate(p.value, p.params);
        if (d) {
          current.start = d.value;
          current.allDay = d.allDay;
          // CAL-010: the zone of its times kept as the event's.
          // A time in UTC repeats in UTC (RFC 5545 §3.3.10); a floating one in the reader's wall time.
          if (!d.allDay && p.params.TZID && isZone(p.params.TZID)) current.timeZone = p.params.TZID;
          else if (!d.allDay && /Z$/i.test(p.value.trim())) current.timeZone = 'UTC';
        }
        break;
      }
      case 'RECURRENCE-ID': {
        const d = readDate(p.value, p.params);
        if (d) current.recurrenceId = d.value;
        break;
      }
      case 'STATUS':
        current.cancelled = p.value.toUpperCase() === 'CANCELLED';
        break;
      case 'DTEND': {
        const d = readDate(p.value, p.params);
        if (d) current.end = d.value;
        break;
      }
      case 'DURATION': {
        const end = current.start ? addDuration(current.start, p.value) : undefined;
        if (end) current.end = end;
        break;
      }
      case 'LOCATION':
        current.location = text;
        break;
      case 'DESCRIPTION':
        current.description = text;
        break;
      case 'URL':
        current.url = p.value;
        break;
      case 'RRULE':
        current.recurrence = p.value;
        break;
      case 'EXDATE':
        for (const v of p.value.split(',')) {
          const d = readDate(v, p.params);
          if (d) (current.exceptions ??= []).push(d.value);
        }
        break;
      case 'CATEGORIES':
        (current.categories ??= []).push(...p.value.split(/(?<!\\),/).map(unescapeText).filter(Boolean));
        break;
      case 'ATTENDEE': {
        const who = p.params.CN ?? p.value.replace(/^mailto:/i, '');
        if (who) (current.attendees ??= []).push(who);
        break;
      }
    }
  }
  for (const o of overrides) {
    const master = events.find((e) => e.uid === o.uid && e.recurrence);
    if (!master) continue;
    if (o.cancelled) (master.exceptions ??= []).push(o.from);
    else (master.moved ??= []).push({ from: o.from, start: o.start, ...(o.end ? { end: o.end } : {}) });
  }
  // An event read without its own properties (`recurrenceId` and `cancelled` are only for occurrences).
  for (const e of events) {
    delete (e as { recurrenceId?: string }).recurrenceId;
    delete (e as { cancelled?: boolean }).cancelled;
  }
  return events;
}

/** `start` plus an iCalendar DURATION (`PT1H30M`, `P1D`). */
export function addDuration(start: string, duration: string): string | undefined {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration.trim());
  if (!m) return undefined;
  const sign = m[1] === '-' ? -1 : 1;
  const days = Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0);
  const minutes = Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0) + Number(m[6] ?? 0) / 60;
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    const d = new Date(`${start}T00:00`);
    d.setDate(d.getDate() + sign * days);
    return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const d = new Date(start);
  d.setDate(d.getDate() + sign * days);
  d.setMinutes(d.getMinutes() + sign * minutes);
  return localIso(d);
}

/** The VEVENT of an event, its lines unfolded. */
function masterLines(e: CalEvent, stamp: Date): string[] {
  const zone = zoneOfWrite(e);
  const lines = ['BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${writeDate(localIso(stamp)).value}`];
  const start = writeDate(e.start, zone);
  lines.push(`DTSTART${start.params}:${start.value}`);
  if (e.end) {
    const end = writeDate(e.end, zone);
    lines.push(`DTEND${end.params}:${end.value}`);
  }
  lines.push(`SUMMARY:${escapeText(e.title)}`);
  if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
  if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
  if (e.url) lines.push(`URL:${e.url}`);
  if (e.recurrence) lines.push(`RRULE:${e.recurrence}`);
  for (const x of e.exceptions ?? []) {
    const d = writeDate(x, zone);
    lines.push(`EXDATE${d.params}:${d.value}`);
  }
  if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(',')}`);
  for (const who of e.attendees ?? []) lines.push(/@/.test(who) && !/\s/.test(who) ? `ATTENDEE:mailto:${who}` : `ATTENDEE;CN="${who.replace(/"/g, "'")}":invalid:nomail`);
  for (const m of e.reminders ?? []) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${trigger(m)}`, 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}

/** CAL-009: the occurrences moved on their own, each a VEVENT with its RECURRENCE-ID. */
function movedLines(e: CalEvent, stamp: Date): string[] {
  const zone = zoneOfWrite(e);
  return (e.moved ?? []).flatMap((m) => {
    const from = writeDate(m.from, zone);
    const start = writeDate(m.start, zone);
    const end = m.end ? writeDate(m.end, zone) : undefined;
    return ['BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${writeDate(localIso(stamp)).value}`, `RECURRENCE-ID${from.params}:${from.value}`, `DTSTART${start.params}:${start.value}`, ...(end ? [`DTEND${end.params}:${end.value}`] : []), `SUMMARY:${escapeText(e.title)}`, 'END:VEVENT'];
  });
}

/** The VEVENTs of an event — the event, then its moved occurrences — their lines folded. */
export function writeEvent(e: CalEvent, stamp = new Date()): string {
  return [...masterLines(e, stamp), ...movedLines(e, stamp)].map(fold).join('\r\n');
}

/**
 * A calendar file holding these events, with the time zones their times are
 * written in, and other components already written (the to-dos, TASK-003).
 */
export function writeCalendar(events: CalEvent[], stamp = new Date(), others: string[] = []): string {
  const zones = timeZonesOf(events);
  return [`BEGIN:VCALENDAR`, 'VERSION:2.0', 'PRODID:-//Progressive Web Office//Calendar//EN', 'CALSCALE:GREGORIAN', ...zones, ...events.map((e) => writeEvent(e, stamp)), ...others, 'END:VCALENDAR', ''].join('\r\n');
}

/** The VTIMEZONEs of the zones events are written in, covering their years. */
function timeZonesOf(events: CalEvent[]): string[] {
  const years = new Map<string, [number, number]>();
  for (const e of events) {
    const zone = zoneOfWrite(e);
    if (!zone) continue;
    const y = Number(e.start.slice(0, 4));
    const until = /UNTIL=(\d{4})/.exec(e.recurrence ?? '')?.[1];
    const last = Math.min(y + 50, until ? Number(until) : y + 10);
    const [a, b] = years.get(zone) ?? [y - 1, last];
    years.set(zone, [Math.min(a, y - 1), Math.max(b, last)]);
  }
  return [...years].map(([zone, [a, b]]) => vtimezone(zone, a, b));
}

const offsetText = (minutes: number): string => `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}${pad(Math.abs(minutes) % 60)}`;

/**
 * CAL-010: a VTIMEZONE for a zone, from the browser's time zone data: each
 * change of offset between the start of `fromYear` and the end of `toYear`
 * an observance of its own (DAYLIGHT when the clocks go forward).
 */
export function vtimezone(zone: string, fromYear: number, toYear: number): string {
  const lines = ['BEGIN:VTIMEZONE', `TZID:${zone}`];
  const first = Date.UTC(fromYear, 0, 1);
  const last = Date.UTC(toYear + 1, 0, 1);
  const day = 86_400_000;
  let at = first;
  let offset = zoneOffset(at, zone);
  const changes: [number, number, number][] = [];
  for (let t = first + day; t <= last; t += day) {
    const next = zoneOffset(t, zone);
    if (next === offset) {
      at = t;
      continue;
    }
    // The minute of the change, between `at` and `t`.
    let lo = at;
    let hi = t;
    while (hi - lo > 60_000) {
      const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
      if (zoneOffset(mid, zone) === offset) lo = mid;
      else hi = mid;
    }
    changes.push([hi, offset, next]);
    offset = next;
    at = t;
  }
  const wall = (t: number, off: number): string => new Date(t + off * 60_000).toISOString().replace(/[-:]/g, '').slice(0, 15);
  if (!changes.length) lines.push('BEGIN:STANDARD', `DTSTART:${wall(first, offset)}`, `TZOFFSETFROM:${offsetText(offset)}`, `TZOFFSETTO:${offsetText(offset)}`, 'END:STANDARD');
  for (const [t, from, to] of changes) {
    const kind = to > from ? 'DAYLIGHT' : 'STANDARD';
    lines.push(`BEGIN:${kind}`, `DTSTART:${wall(t, from)}`, `TZOFFSETFROM:${offsetText(from)}`, `TZOFFSETTO:${offsetText(to)}`, `END:${kind}`);
  }
  lines.push('END:VTIMEZONE');
  return lines.join('\r\n');
}

// --- recurrence ----------------------------------------------------------------

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * The starts of the occurrences of an event between two days (`from`
 * included, `to` excluded, `YYYY-MM-DD`), as wall times of `viewer` (the
 * user's zone): DAILY, WEEKLY (BYDAY), MONTHLY (BYMONTHDAY, or the day of
 * the start) and YEARLY rules, with INTERVAL, COUNT and UNTIL; EXDATE left
 * out. CAL-009: the rule is followed in the event's time zone, so that its
 * wall time there stays the same when the clocks change; an occurrence
 * moved on its own is at its new start. At most 1000 occurrences.
 */
export function occurrences(e: Pick<CalEvent, 'start' | 'end' | 'recurrence' | 'exceptions' | 'timeZone' | 'moved'>, from: string, to: string, viewer = userZone()): string[] {
  const timed = e.start.length > 10;
  const zone = timed && e.recurrence && e.timeZone && e.timeZone !== viewer && isZone(e.timeZone) ? e.timeZone : undefined;
  const moved = new Map((e.moved ?? []).map((m) => [m.from.slice(0, 16), m.start]));
  const inWindow = (s: string): boolean => s.slice(0, 10) >= from && s.slice(0, 10) < to;
  if (!zone && !moved.size) return expand(e, from, to);
  const shift = (d: string, days: number): string => {
    const x = new Date(`${d}T00:00Z`);
    x.setUTCDate(x.getUTCDate() + days);
    return x.toISOString().slice(0, 10);
  };
  // Wide enough for a moved occurrence or a change of zone to fall in the window.
  const [a, b] = [shift(from, -31), shift(to, 31)];
  const toViewer = (wall: string): string => (zone ? wallTime(wallToUtc(wall, zone), viewer) : wall);
  const toZone = (wall: string): string => (zone ? wallTime(wallToUtc(wall, viewer), zone) : wall);
  const skip = new Set((e.exceptions ?? []).map((x) => x.slice(0, 10)));
  const starts = expand({ ...e, start: toZone(e.start), exceptions: [] }, a, b)
    .map(toViewer)
    .filter((s) => !skip.has(s.slice(0, 10)))
    .map((s) => moved.get(s.slice(0, 16)) ?? s)
    .filter(inWindow);
  return [...new Set(starts)].sort().slice(0, 1000);
}

/** The occurrences of a rule, in the wall time of the event's start. */
function expand(e: Pick<CalEvent, 'start' | 'end' | 'recurrence' | 'exceptions'>, from: string, to: string): string[] {
  const day = (s: string): string => s.slice(0, 10);
  if (!e.recurrence) return day(e.start) < to && day(e.end ?? e.start) >= from ? [e.start] : [];
  const rule = Object.fromEntries(e.recurrence.split(';').map((p) => p.split('=') as [string, string]));
  const freq = rule.FREQ;
  const interval = Math.max(1, Number(rule.INTERVAL ?? 1));
  const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
  const until = rule.UNTIL ? (readDate(rule.UNTIL)?.value ?? '9999') : '9999';
  const time = e.start.length > 10 ? e.start.slice(10) : '';
  const first = new Date(`${day(e.start)}T00:00`);
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((d) => DAYS.indexOf(d.slice(-2))).filter((d) => d >= 0) : undefined;
  const byMonthDay = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : undefined;
  const skip = new Set((e.exceptions ?? []).map(day));
  const out: string[] = [];
  let n = 0;
  const iso = (d: Date): string => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  for (let i = 0, guard = 0; guard < 20_000 && n < count; i++, guard++) {
    // The days of the i-th period.
    let days: Date[];
    if (freq === 'DAILY') days = [new Date(first.getFullYear(), first.getMonth(), first.getDate() + i * interval)];
    else if (freq === 'WEEKLY') {
      const monday = new Date(first.getFullYear(), first.getMonth(), first.getDate() - ((first.getDay() + 6) % 7) + i * 7 * interval);
      days = (byDay ?? [first.getDay()]).map((wd) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + ((wd + 6) % 7))).sort((a, b) => a.getTime() - b.getTime());
    } else if (freq === 'MONTHLY') {
      const y = first.getFullYear();
      const mo = first.getMonth() + i * interval;
      days = (byMonthDay ?? [first.getDate()]).map((d) => new Date(y, mo, d)).filter((d) => d.getMonth() === ((mo % 12) + 12) % 12);
    } else if (freq === 'YEARLY') days = [new Date(first.getFullYear() + i * interval, first.getMonth(), first.getDate())].filter((d) => d.getDate() === first.getDate());
    else return [e.start];
    for (const d of days) {
      const key = iso(d);
      if (key < day(e.start)) continue;
      if (key > until.slice(0, 10) || n >= count) return out;
      n++;
      if (key >= to) return out;
      if (key >= from && !skip.has(key)) out.push(key + time);
      if (out.length >= 1000) return out;
    }
  }
  return out;
}

// --- writing back to a server --------------------------------------------------

/** The lines of a calendar without the alarms of its event. */
function withoutAlarmsOfEvent(lines: string[]): string[] {
  const [first, last] = masterRange(lines);
  const out: string[] = [];
  let inAlarm = false;
  lines.forEach((l, i) => {
    const inEvent = i > first && i < last;
    if (inEvent && /^BEGIN:VALARM$/i.test(l)) inAlarm = true;
    if (!inAlarm) out.push(l);
    if (inAlarm && /^END:VALARM$/i.test(l)) inAlarm = false;
  });
  return out;
}

/** The lines of the event of a calendar (its BEGIN and END:VEVENT): the first VEVENT without a RECURRENCE-ID. */
function masterRange(lines: string[]): [number, number] {
  let begin = -1;
  let depth = 0;
  let isOccurrence = false;
  let fallback: [number, number] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (begin < 0) {
      if (/^BEGIN:VEVENT$/i.test(l)) {
        begin = i;
        depth = 0;
        isOccurrence = false;
      }
      continue;
    }
    if (/^BEGIN:/i.test(l)) depth++;
    else if (/^END:VEVENT$/i.test(l) && depth === 0) {
      fallback ??= [begin, i];
      if (!isOccurrence) return [begin, i];
      begin = -1;
    } else if (/^END:/i.test(l)) depth--;
    else if (depth === 0 && nameOf(l) === 'RECURRENCE-ID') isOccurrence = true;
  }
  return fallback ?? [-1, -1];
}

const unfolded = (text: string): string[] => text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter((l) => l.length);
const nameOf = (line: string): string => (/^[^:;]+/.exec(line)?.[0] ?? '').toUpperCase();

/**
 * CAL-006: an event written back into the calendar text it was read from:
 * its fields replaced, what the calendar holds besides them kept — time
 * zones, alarms, organiser, other properties, and the attendees' lines
 * (with their answers) while the attendees are the same.
 */
export function mergeEvent(raw: string, e: CalEvent, stamp = new Date()): string {
  const lines = unfolded(raw);
  const before = readCalendar(raw).find((x) => x.uid === e.uid);
  const sameAttendees = JSON.stringify(before?.attendees ?? []) === JSON.stringify(e.attendees ?? []);
  // The alarms of the calendar kept while the reminders are the same; else ours in their place.
  const sameAlarms = JSON.stringify([...(before?.reminders ?? [])].sort()) === JSON.stringify([...(e.reminders ?? [])].sort());
  const withoutAlarms = (ls: string[]): string[] => {
    const out: string[] = [];
    let inAlarm = false;
    for (const l of ls) {
      if (/^BEGIN:VALARM$/i.test(l)) inAlarm = true;
      if (!inAlarm) out.push(l);
      if (/^END:VALARM$/i.test(l)) inAlarm = false;
    }
    return out;
  };
  const known = new Set(['DTSTAMP', 'DTSTART', 'DTEND', 'DURATION', 'SUMMARY', 'LOCATION', 'DESCRIPTION', 'URL', 'RRULE', 'EXDATE', 'CATEGORIES', ...(sameAttendees ? [] : ['ATTENDEE'])]);
  const written = masterLines(e, stamp);
  const ours = (sameAlarms ? withoutAlarms(written) : written).filter((l) => !/^(BEGIN|END):VEVENT$/.test(l) && nameOf(l) !== 'UID' && (sameAttendees ? nameOf(l) !== 'ATTENDEE' : true));
  const source = sameAlarms ? lines : withoutAlarmsOfEvent(lines);
  // CAL-009: the event itself, not one of its occurrences moved on its own (RECURRENCE-ID).
  const [first, last] = masterRange(source);
  const out: string[] = [];
  let depth = 0;
  source.forEach((line, i) => {
    if (i <= first || i >= last) {
      out.push(line);
      return;
    }
    const n = nameOf(line);
    if (n === 'BEGIN') depth++;
    if (n === 'END' && depth > 0) depth--;
    if (depth === 0 && known.has(n)) return;
    out.push(line);
    if (n === 'UID' && depth === 0) out.push(...ours);
  });
  // CAL-010: the time zone its times are now written in, when the calendar lacks it.
  const zone = zoneOfWrite(e);
  if (zone && !out.some((l) => l === `TZID:${zone}`)) {
    const at = out.findIndex((l) => /^BEGIN:(VEVENT|VTODO|VJOURNAL)$/i.test(l));
    const y = Number(e.start.slice(0, 4));
    out.splice(at < 0 ? out.length : at, 0, ...vtimezone(zone, y - 1, y + 10).split('\r\n'));
  }
  return out.map(fold).join('\r\n') + '\r\n';
}
