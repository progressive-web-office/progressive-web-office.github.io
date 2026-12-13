/** NOTE-012: the days of the month calendar shown for date fields. */

const pad = (n: number): string => String(n).padStart(2, '0');

/** `2026-03-01`: the day as a date field writes it. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The weeks of the month `month` (0 to 11) of `year`, six of them, each from
 * `firstDay` (1 Monday … 7 Sunday), with the days of the months around.
 */
export function monthGrid(year: number, month: number, firstDay: number): Date[][] {
  const first = new Date(year, month, 1);
  const back = (first.getDay() - (firstDay % 7) + 7) % 7;
  const start = new Date(year, month, 1 - back);
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)));
}

/** A day moved by days, months or years; a day missing in the month lands on its last day. */
export function moveDay(d: Date, by: { days?: number; months?: number; years?: number }): Date {
  if (by.days) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + by.days);
  const months = (by.months ?? 0) + (by.years ?? 0) * 12;
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}

/** The day of a date or date-and-time field, if it holds one. */
export function fieldDay(value: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(value);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dayKey(d) === `${m[1]}-${m[2]}-${m[3]}` ? d : undefined;
}

/** The value of a field once `day` is chosen; a date and time keeps its time (midnight when it had none). */
export function withDay(type: 'date' | 'datetime-local', value: string, day: Date): string {
  if (type === 'date') return dayKey(day);
  const time = /T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/.exec(value)?.[1] ?? '00:00';
  return `${dayKey(day)}T${time}`;
}
