/**
 * CAL-001, TASK-001, CONTACT-001: events, tasks and contacts kept as Markdown notes — their
 * fields in the front matter, the rest of the note free — so that they are
 * linked, found, tagged and shown like any note. Writing a note keeps its
 * other properties, their lines and its text.
 */
import { parseFrontMatter, writeFrontMatter } from '../document/frontmatter';
import { changed, readProperties, writeProperties, type Property, type PropertyValue } from '../document/note-properties';
import type { CalEvent, MovedOccurrence } from './ical';
import { isZone, storedToWall, userZone, wallToStored } from './time';
import type { Contact } from './vcard';
import { TASK_STATUSES, type CalTask, type TaskStatus } from './vtodo';

/** Where a note was synchronised from (CAL-006, CONTACT-005): its address on the server and its version. */
export interface Remote {
  href: string;
  etag?: string;
}

export const EVENT_TYPE = '[[Event]]';
export const PERSON_TYPE = '[[Person]]';
export const TASK_TYPE = '[[Task]]';

type Value = string | string[] | boolean | number | undefined;

/** The properties of a note, by key. */
function valuesOf(text: string): { values: Map<string, Value>; body: string } {
  const f = parseFrontMatter(text);
  const values = new Map<string, Value>();
  for (const p of readProperties(f.meta, f.extra)) {
    if (!p.key) continue;
    const v = p.value;
    values.set(
      p.key.toLowerCase(),
      v.kind === 'list' ? v.items : v.kind === 'bool' ? v.value : v.kind === 'text' ? v.text || undefined : v.kind === 'date' ? v.value : v.kind === 'number' ? String(v.value) : v.text,
    );
  }
  return { values, body: f.body };
}

const asValue = (v: Value): PropertyValue | undefined =>
  v === undefined || (Array.isArray(v) && !v.length) || v === '' ? undefined : Array.isArray(v) ? { kind: 'list', items: v } : typeof v === 'boolean' ? { kind: 'bool', value: v } : typeof v === 'number' ? { kind: 'number', value: v } : /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}Z)?)?$/.test(v) ? { kind: 'date', value: v } : { kind: 'text', text: v };

/**
 * A note with these properties set (`undefined` removes one), the others
 * and the text kept; new properties go after the existing ones, in the
 * order given.
 */
export function withValues(text: string, set: [string, Value][], body?: string): string {
  const f = parseFrontMatter(text);
  let props: Property[] = readProperties(f.meta, f.extra);
  for (const [key, value] of set) {
    const v = asValue(value);
    const i = props.findIndex((p) => p.key.toLowerCase() === key.toLowerCase());
    if (i >= 0) {
      if (!v) props = props.filter((_, j) => j !== i);
      else if (JSON.stringify(props[i]!.value) !== JSON.stringify(v)) props[i] = changed(props[i]!, v);
    } else if (v) props.push({ key, value: v, ...(key === 'title' ? { meta: 'title' as const } : {}) });
  }
  const { meta, extra } = writeProperties(props);
  const head = writeFrontMatter(meta, extra).replace(/\n\n$/, '\n');
  // A note that had a front matter keeps its text as it was, blank lines included.
  if (body === undefined && f.body !== text) return `${head}${f.body}`;
  const rest = (body ?? f.body).replace(/^\n+/, '');
  return `${head}\n${rest}`;
}

/** The items of a list property of a note (a single value as one item). */
export function listOf(text: string, key: string): string[] {
  const v = valuesOf(text).values.get(key.toLowerCase());
  return Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
}

const str = (v: Value): string | undefined => (typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : undefined);
const list = (v: Value): string[] | undefined => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : undefined);
/** `[[Ada Lovelace|Ada]]` → `Ada Lovelace`. */
export const unlink = (s: string): string => s.replace(/^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/, '$1').trim();

// --- events --------------------------------------------------------------------

/** Whether a note is an event: its `type`, or a `start` with a `title`. */
export function isEventNote(text: string): boolean {
  const { values } = valuesOf(text);
  const type = str(values.get('type'));
  return type ? unlink(type).toLowerCase() === 'event' : false;
}

/** The event a note holds, and where it was synchronised from. */
export function eventOfNote(text: string, fallbackTitle = ''): (CalEvent & { calendar?: string; remote?: Remote }) | undefined {
  const { values, body } = valuesOf(text);
  const start = str(values.get('start'));
  if (!start || !/^\d{4}-\d{2}-\d{2}/.test(start)) return undefined;
  const allDay = values.get('all day') === true || !/T\d/.test(start);
  const href = str(values.get('caldav'));
  const description = body.trim();
  // CAL-008: kept in UTC, read as local time; a time without a zone is a local time already.
  const time = (v: string): string => (allDay ? v.slice(0, 10) : v.length > 10 ? storedToWall(v) : v);
  const event: CalEvent & { calendar?: string; remote?: Remote } = {
    uid: str(values.get('uid')) ?? '',
    title: str(values.get('title')) ?? fallbackTitle,
    start: time(start),
    allDay,
  };
  const end = str(values.get('end'));
  if (end) event.end = time(end);
  const set = <K extends keyof typeof event>(k: K, v: (typeof event)[K] | undefined): void => {
    if (v !== undefined && !(Array.isArray(v) && !v.length)) event[k] = v;
  };
  set('location', str(values.get('location')));
  set('attendees', list(values.get('attendees'))?.map(unlink));
  set('categories', list(values.get('tags'))?.map((t) => t.replace(/^#/, '')));
  set('recurrence', str(values.get('recurrence')));
  set('exceptions', list(values.get('exceptions'))?.map(time));
  set('moved', list(values.get('moved'))?.map((m) => readMoved(m, time)).filter((m): m is MovedOccurrence => !!m));
  const zone = str(values.get('time zone'));
  if (!allDay && zone && isZone(zone)) event.timeZone = zone;
  set('url', str(values.get('url')));
  const reminders = (list(values.get('reminders')) ?? []).map((m) => Number(m)).filter((m) => Number.isFinite(m) && m >= 0);
  set('reminders', reminders);
  set('calendar', str(values.get('calendar')));
  if (description) event.description = description;
  if (href) event.remote = { href, ...(str(values.get('etag')) ? { etag: str(values.get('etag'))! } : {}) };
  return event;
}

/**
 * An event written into a note (a new one, or `text` kept but for its
 * fields): attendees who are notes of the folder become links.
 */
export function eventNote(e: CalEvent & { calendar?: string; remote?: Remote }, text = '', isNote: (name: string) => boolean = () => false): string {
  const link = (name: string): string => (isNote(name) ? `[[${name}]]` : name);
  // CAL-008: times in UTC, with the zone they were entered in.
  const time = (v: string): string => (e.allDay || v.length <= 10 ? v : wallToStored(v));
  return withValues(
    text,
    [
      ['type', EVENT_TYPE],
      ['title', e.title],
      ['start', time(e.start)],
      ['end', e.end && time(e.end)],
      ['all day', e.allDay || undefined],
      ['time zone', e.allDay ? undefined : (e.timeZone ?? userZone())],
      ['location', e.location],
      ['attendees', e.attendees?.map(link)],
      ['calendar', e.calendar],
      ['recurrence', e.recurrence],
      ['exceptions', e.exceptions?.map(time)],
      ['moved', e.moved?.length ? e.moved.map((m) => `${time(m.from)}=${time(m.start)}${m.end ? `/${time(m.end)}` : ''}`) : undefined],
      ['tags', e.categories],
      ['url', e.url],
      ['reminders', e.reminders?.length ? e.reminders.map(String) : undefined],
      ['uid', e.uid],
      ['caldav', e.remote?.href],
      ['etag', e.remote?.etag],
    ],
    // The description is the text of the note; a note already written keeps its own.
    text ? undefined : e.description ? `${e.description}\n` : '',
  );
}

/** CAL-009: `2026-10-12T07:00:00Z=2026-10-13T12:00:00Z/2026-10-13T13:00:00Z`, the occurrence it replaces, its start and end. */
function readMoved(v: string, time: (s: string) => string): MovedOccurrence | undefined {
  const m = /^\s*([^=]+)=([^/]+)(?:\/(.+))?$/.exec(v);
  if (!m) return undefined;
  return { from: time(m[1]!.trim()), start: time(m[2]!.trim()), ...(m[3] ? { end: time(m[3].trim()) } : {}) };
}

// --- tasks ---------------------------------------------------------------------

export type NoteTask = CalTask & { list?: string; remote?: Remote };

/** Whether a note is a task: its `type`. */
export function isTaskNote(text: string): boolean {
  const type = str(valuesOf(text).values.get('type'));
  return type ? unlink(type).toLowerCase() === 'task' : false;
}

/** The task a note holds (TASK-001); its title is the note's title, else its file name. */
export function taskOfNote(text: string, fallbackTitle = ''): NoteTask | undefined {
  if (!isTaskNote(text)) return undefined;
  const { values, body } = valuesOf(text);
  // CAL-008: times kept in UTC, read as local time; a day stays a day.
  const time = (v: string | undefined): string | undefined => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? (v.length > 10 ? storedToWall(v) : v.slice(0, 10)) : undefined);
  const status = str(values.get('status'))?.toLowerCase();
  const task: NoteTask = { uid: str(values.get('uid')) ?? '', title: str(values.get('title')) ?? fallbackTitle, status: TASK_STATUSES.includes(status as TaskStatus) ? (status as TaskStatus) : 'needs-action' };
  const set = <K extends keyof NoteTask>(k: K, v: NoteTask[K] | undefined): void => {
    if (v !== undefined && !(Array.isArray(v) && !v.length) && !(typeof v === 'number' && Number.isNaN(v))) task[k] = v;
  };
  set('due', time(str(values.get('due'))));
  set('start', time(str(values.get('start'))));
  set('completed', time(str(values.get('completed'))));
  const priority = Number(str(values.get('priority')));
  if (Number.isInteger(priority) && priority >= 1 && priority <= 9) task.priority = priority;
  const percent = Number(str(values.get('percent')));
  if (str(values.get('percent')) !== undefined && Number.isInteger(percent) && percent >= 0 && percent <= 100) task.percent = percent;
  set('list', str(values.get('list')));
  set('categories', list(values.get('tags'))?.map((t) => t.replace(/^#/, '')));
  set('url', str(values.get('url')));
  if (body.trim()) task.description = body.trim();
  const href = str(values.get('caldav'));
  if (href) task.remote = { href, ...(str(values.get('etag')) ? { etag: str(values.get('etag'))! } : {}) };
  return task;
}

/** A task written into a note (a new one, or `text` kept but for its fields), its times in UTC. */
export function taskNote(task: NoteTask, text = ''): string {
  const time = (v: string | undefined): string | undefined => (v && v.length > 10 ? wallToStored(v) : v);
  return withValues(
    text,
    [
      ['type', TASK_TYPE],
      ['title', task.title],
      ['status', task.status],
      ['due', time(task.due)],
      ['start', time(task.start)],
      ['completed', time(task.completed)],
      ['priority', task.priority],
      ['percent', task.percent],
      ['list', task.list],
      ['tags', task.categories],
      ['url', task.url],
      ['uid', task.uid],
      ['caldav', task.remote?.href],
      ['etag', task.remote?.etag],
    ],
    text ? undefined : task.description ? `${task.description}\n` : '',
  );
}

// --- contacts ------------------------------------------------------------------

export function isPersonNote(text: string): boolean {
  const type = str(valuesOf(text).values.get('type'));
  return type ? ['person', 'contact'].includes(unlink(type).toLowerCase()) : false;
}

/** The contact a note holds; its name is the note's title, else its file name. */
export function contactOfNote(text: string, fallbackName = ''): Contact & { remote?: Remote } {
  const { values, body } = valuesOf(text);
  const contact: Contact & { remote?: Remote } = { uid: str(values.get('uid')) ?? '', name: str(values.get('title')) ?? fallbackName };
  const set = <K extends keyof typeof contact>(k: K, v: (typeof contact)[K] | undefined): void => {
    if (v !== undefined && !(Array.isArray(v) && !v.length)) contact[k] = v;
  };
  set('givenName', str(values.get('first name')));
  set('familyName', str(values.get('last name')));
  set('emails', list(values.get('emails')));
  set('phones', list(values.get('phones')));
  set('organization', str(values.get('organization')) && unlink(str(values.get('organization'))!));
  set('role', str(values.get('role')));
  set('birthday', str(values.get('birthday')));
  set('address', str(values.get('address')));
  set('website', str(values.get('website')));
  set('categories', list(values.get('tags'))?.map((t) => t.replace(/^#/, '')).filter((t) => t !== 'person'));
  if (body.trim()) contact.note = body.trim();
  const href = str(values.get('carddav'));
  if (href) contact.remote = { href, ...(str(values.get('etag')) ? { etag: str(values.get('etag'))! } : {}) };
  return contact;
}

/** A contact written into a note (a new one, or `text` kept but for its fields); its organisation a link when it is a note. */
export function contactNote(c: Contact & { remote?: Remote }, text = '', isNote: (name: string) => boolean = () => false): string {
  return withValues(
    text,
    [
      ['type', PERSON_TYPE],
      ['title', c.name],
      ['first name', c.givenName],
      ['last name', c.familyName],
      ['emails', c.emails],
      ['phones', c.phones],
      ['organization', c.organization && (isNote(c.organization) ? `[[${c.organization}]]` : c.organization)],
      ['role', c.role],
      ['birthday', c.birthday],
      ['address', c.address],
      ['website', c.website],
      ['tags', c.categories?.length ? c.categories : text ? undefined : ['person']],
      ['uid', c.uid],
      ['carddav', c.remote?.href],
      ['etag', c.remote?.etag],
    ],
    text ? undefined : c.note ? `${c.note}\n` : '',
  );
}

/** A file name from a title: what file systems refuse taken out. */
export const safeName = (title: string): string => title.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

/** The folder of the events of a day: `Events/2026/10/05`. */
export const eventFolder = (folder: string, start: string): string => `${folder ? `${folder}/` : ''}${start.slice(0, 4)}/${start.slice(5, 7)}/${start.slice(8, 10)}`;

/**
 * The path of a new event's note, in the folder of its day:
 * `Events/2026/10/05/2026-10-05 Kick-off.md` — the day kept in its name, so
 * that events of the same title on other days have other names to link.
 */
export const eventPath = (folder: string, e: Pick<CalEvent, 'start' | 'title'>): string => `${eventFolder(folder, e.start)}/${e.start.slice(0, 10)} ${safeName(e.title)}.md`;
export const taskPath = (folder: string, t: Pick<CalTask, 'title'>): string => `${folder ? `${folder}/` : ''}${safeName(t.title)}.md`;
export const contactPath = (folder: string, c: Pick<Contact, 'name'>): string => `${folder ? `${folder}/` : ''}${safeName(c.name)}.md`;
