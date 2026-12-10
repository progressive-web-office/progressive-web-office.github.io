/**
 * CAL-008: times kept in UTC (`2026-10-05T07:00:00Z`), shown and entered in
 * a time zone's wall time (`2026-10-05T09:00` in Paris). The browser's time
 * zone data (Intl) gives the offsets; no table of zones is shipped.
 */

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** The user's time zone (IANA name), as the browser has it. */
export function userZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Whether the browser knows a time zone by this name. */
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string): Intl.DateTimeFormat {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formats.set(zone, f);
  }
  return f;
}

/** The parts of a moment's wall time in a zone. */
function parts(utcMs: number, zone: string): [number, number, number, number, number, number] {
  const p = format(zone).formatToParts(new Date(utcMs));
  const get = (t: string): number => Number(p.find((x) => x.type === t)?.value);
  return [get('year'), get('month'), get('day'), get('hour') % 24, get('minute'), get('second')];
}

/** The offset of a zone at a moment, in minutes east of UTC. */
export function zoneOffset(utcMs: number, zone: string): number {
  const [y, mo, d, h, mi, s] = parts(utcMs, zone);
  return Math.round((Date.UTC(y, mo - 1, d, h, mi, s) - Math.floor(utcMs / 1000) * 1000) / 60_000);
}

/**
 * The moment of a wall time in a zone. A wall time skipped when the clocks
 * go forward is taken after the change; one repeated when they go back, the
 * first time.
 */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  try {
    const before = zoneOffset(guess - 12 * 3_600_000, zone);
    const after = zoneOffset(guess + 12 * 3_600_000, zone);
    // The earlier offset first (the first of a repeated hour), then the later one.
    for (const off of [Math.max(before, after), Math.min(before, after)]) {
      const t = guess - off * 60_000;
      if (zoneOffset(t, zone) === off) return t;
    }
    // Skipped when the clocks went forward: after the change.
    return guess - before * 60_000;
  } catch {
    return new Date(y, mo - 1, d, h, mi, s).getTime();
  }
}

/** A moment's wall time in a zone: `YYYY-MM-DDTHH:mm`. */
export function wallTime(utcMs: number, zone = userZone()): string {
  const [y, mo, d, h, mi] = parts(utcMs, zone);
  return `${pad(y, 4)}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
}

/** A moment written in UTC: `2026-10-05T07:00:00Z`. */
export const utcIso = (utcMs: number): string => new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, 'Z');

const WALL = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;

/** A wall time of a zone (`2026-10-05T09:00`) as a moment; NaN when it is not one. */
export function wallToUtc(wall: string, zone = userZone()): number {
  const m = WALL.exec(wall);
  if (!m) return NaN;
  const n = m.slice(1).map((x) => Number(x ?? 0));
  return zonedToUtc(n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5] ?? 0, zone);
}

/** Whether a stored time says its zone: `Z` or an offset (`+02:00`). */
export const hasZone = (value: string): boolean => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim());

/**
 * A stored time as the wall time of `zone`: a time in UTC or with an
 * offset converted; a time without a zone (written by an earlier version
 * or by hand) taken as a wall time already.
 */
export function storedToWall(value: string, zone = userZone()): string {
  const v = value.trim();
  if (!hasZone(v)) return v.slice(0, 16).replace(' ', 'T');
  const t = Date.parse(v);
  return Number.isNaN(t) ? v.slice(0, 16) : wallTime(t, zone);
}

/** A wall time of `zone` as it is stored: in UTC. */
export function wallToStored(wall: string, zone = userZone()): string {
  const t = wallToUtc(wall, zone);
  return Number.isNaN(t) ? wall : utcIso(t);
}
