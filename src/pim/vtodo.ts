/**
 * TASK-003: tasks as iCalendar to-dos (VTODO, RFC 5545 §3.6.2) — read from
 * a calendar text, written alone, and written back into the text they were
 * read from with what PWO does not read kept (alarms, relations, the
 * properties of other applications).
 */
import { contentLines, escapeText, fold, readDate, unescapeText, writeDate } from './ical';

export type TaskStatus = 'needs-action' | 'in-process' | 'completed' | 'cancelled';
export const TASK_STATUSES: TaskStatus[] = ['needs-action', 'in-process', 'completed', 'cancelled'];

export interface CalTask {
  uid: string;
  title: string;
  status: TaskStatus;
  /** When it is due: a day (`2026-10-07`) or a local time (`2026-10-07T17:00`). */
  due?: string;
  /** When it may start: a day or a local time. */
  start?: string;
  /** When it was done: a local time. */
  completed?: string;
  /** 1 (highest) to 9 (lowest); none when not set. */
  priority?: number;
  /** How much is done, 0 to 100. */
  percent?: number;
  categories?: string[];
  description?: string;
  url?: string;
}

const isStatus = (s: string): s is TaskStatus => (TASK_STATUSES as string[]).includes(s);

/** The to-dos of an iCalendar text; its other components are left out. */
export function readTasks(text: string): CalTask[] {
  const out: CalTask[] = [];
  let current: Partial<CalTask> | undefined;
  let depth = 0;
  for (const p of contentLines(text)) {
    if (p.name === 'BEGIN') {
      if (p.value.toUpperCase() === 'VTODO' && !current) {
        current = {};
        depth = 0;
      } else if (current) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (current && depth > 0) depth--;
      else if (current && p.value.toUpperCase() === 'VTODO') {
        const { uid, title, status, ...rest } = current;
        out.push({ uid: uid ?? crypto.randomUUID(), title: title ?? '', status: status ?? 'needs-action', ...rest });
        current = undefined;
      }
      continue;
    }
    if (!current || depth > 0) continue;
    const value = unescapeText(p.value);
    const date = (): string | undefined => readDate(p.value, p.params)?.value;
    switch (p.name) {
      case 'UID':
        current.uid = p.value;
        break;
      case 'SUMMARY':
        current.title = value;
        break;
      case 'DESCRIPTION':
        if (value.trim()) current.description = value;
        break;
      case 'STATUS': {
        const s = p.value.trim().toLowerCase();
        if (isStatus(s)) current.status = s;
        break;
      }
      case 'DUE':
        current.due = date();
        break;
      case 'DTSTART':
        current.start = date();
        break;
      case 'COMPLETED':
        current.completed = date();
        break;
      case 'PRIORITY': {
        const n = Number(p.value);
        // 0 is "not set" (§3.8.1.9).
        if (Number.isInteger(n) && n >= 1 && n <= 9) current.priority = n;
        break;
      }
      case 'PERCENT-COMPLETE': {
        const n = Number(p.value);
        if (Number.isInteger(n) && n >= 0 && n <= 100) current.percent = n;
        break;
      }
      case 'CATEGORIES':
        current.categories = [...(current.categories ?? []), ...p.value.split(/(?<!\\),/).map((c) => unescapeText(c).trim()).filter(Boolean)];
        break;
      case 'URL':
        current.url = p.value.trim();
        break;
    }
  }
  // Fields not set are left out, for the tasks to compare as written.
  return out.map((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as unknown as CalTask);
}

/** The properties of a to-do PWO reads, as it writes them. */
const OURS = new Set(['DTSTAMP', 'SUMMARY', 'DESCRIPTION', 'STATUS', 'DUE', 'DTSTART', 'DURATION', 'COMPLETED', 'PRIORITY', 'PERCENT-COMPLETE', 'CATEGORIES', 'URL']);

/** The lines of a to-do but its BEGIN, END and UID, unfolded. */
function fields(t: CalTask, stamp: Date): string[] {
  const lines = [`DTSTAMP:${writeDate(stamp.toISOString()).value}`, `SUMMARY:${escapeText(t.title)}`];
  // Times in UTC: a to-do does not repeat here, its zone does not matter.
  const date = (name: string, v: string | undefined): void => {
    if (!v) return;
    const d = writeDate(v);
    lines.push(`${name}${d.params}:${d.value}`);
  };
  date('DTSTART', t.start);
  date('DUE', t.due);
  lines.push(`STATUS:${t.status.toUpperCase()}`);
  // COMPLETED is a time in UTC (§3.8.2.1), a day taken at its start.
  if (t.completed) lines.push(`COMPLETED:${writeDate(t.completed.length === 10 ? `${t.completed}T00:00` : t.completed).value}`);
  if (t.priority) lines.push(`PRIORITY:${t.priority}`);
  if (t.percent !== undefined) lines.push(`PERCENT-COMPLETE:${t.percent}`);
  if (t.categories?.length) lines.push(`CATEGORIES:${t.categories.map(escapeText).join(',')}`);
  if (t.description) lines.push(`DESCRIPTION:${escapeText(t.description)}`);
  if (t.url) lines.push(`URL:${t.url}`);
  return lines;
}

/** A to-do (its VTODO, lines folded), to put in a calendar. */
export function writeTask(t: CalTask, stamp = new Date()): string {
  return ['BEGIN:VTODO', `UID:${t.uid}`, ...fields(t, stamp), 'END:VTODO'].map(fold).join('\r\n');
}

const nameOf = (line: string): string => (/^[^:;]+/.exec(line)?.[0] ?? '').toUpperCase();

/**
 * TASK-004: a to-do written back into the calendar text it was read from:
 * its fields replaced in its VTODO, the rest of the text kept.
 */
export function mergeTask(raw: string, t: CalTask, stamp = new Date()): string {
  const lines = raw.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter((l) => l.length);
  // Its VTODO: the one with its UID, else the first.
  const ranges: [number, number, string][] = [];
  let begin = -1;
  let depth = 0;
  let uid = '';
  lines.forEach((l, i) => {
    if (begin < 0) {
      if (/^BEGIN:VTODO$/i.test(l)) [begin, depth, uid] = [i, 0, ''];
      return;
    }
    if (/^BEGIN:/i.test(l)) depth++;
    else if (/^END:VTODO$/i.test(l) && depth === 0) {
      ranges.push([begin, i, uid]);
      begin = -1;
    } else if (/^END:/i.test(l)) depth--;
    else if (depth === 0 && nameOf(l) === 'UID') uid = l.slice(l.indexOf(':') + 1).trim();
  });
  const range = ranges.find((r) => r[2] === t.uid) ?? ranges[0];
  if (!range) return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Progressive Web Office//Tasks//EN\r\n${writeTask(t, stamp)}\r\nEND:VCALENDAR\r\n`;
  const [first, last] = range;
  const out: string[] = [];
  depth = 0;
  let uidSeen = false;
  lines.forEach((line, i) => {
    if (i <= first || i >= last) {
      out.push(line);
      return;
    }
    const n = nameOf(line);
    if (n === 'BEGIN') depth++;
    if (n === 'END' && depth > 0) depth--;
    if (depth === 0 && OURS.has(n)) return;
    out.push(line);
    if (depth === 0 && n === 'UID' && !uidSeen) {
      uidSeen = true;
      out.push(...fields(t, stamp));
    }
  });
  // A to-do without a UID: its fields after its BEGIN.
  if (!uidSeen) out.splice(first + 1, 0, `UID:${t.uid}`, ...fields(t, stamp));
  return out.map(fold).join('\r\n') + '\r\n';
}
