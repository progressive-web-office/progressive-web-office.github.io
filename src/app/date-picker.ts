/**
 * NOTE-012: a month calendar in the language of the interface for the date
 * and date-and-time fields, in place of the system's picker (small, and in
 * the system's language). A click on such a field, or Alt+↓ in it, shows it;
 * the keyboard moves through it (arrows by day and week, Page Up and Page
 * Down by month, with Shift by year, Home and End in the week), Enter
 * chooses and Escape closes. The field can still be typed in.
 */
import { h } from './dom';
import { getLocale, t } from '../i18n';
import { dayKey, fieldDay, monthGrid, moveDay, withDay } from './date-picker-model';

const TYPES = new Set(['date', 'datetime-local']);

const dateField = (el: EventTarget | null): el is HTMLInputElement => el instanceof HTMLInputElement && TYPES.has(el.type) && !el.readOnly && !el.disabled;

/** The first day of the week where the language is spoken: 1 Monday … 7 Sunday. */
function firstDayOfWeek(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
    return l.getWeekInfo?.().firstDay ?? l.weekInfo?.firstDay ?? 1;
  } catch {
    return 1;
  }
}

interface Open {
  input: HTMLInputElement;
  picker: HTMLElement;
  active: Date;
}

let open: Open | undefined;
let installed = false;

function close(refocus: boolean): void {
  if (!open) return;
  const { input, picker } = open;
  open = undefined;
  picker.remove();
  if (refocus) input.focus({ preventScroll: true });
}

function choose(day: Date): void {
  if (!open) return;
  const { input } = open;
  input.value = withDay(input.type as 'date' | 'datetime-local', input.value, day);
  // The field has the focus again when it tells of its change (a form drawn again keeps it there).
  close(true);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function render(focusGrid: boolean): void {
  if (!open) return;
  const { input, picker, active } = open;
  const lang = getLocale();
  const chosen = fieldDay(input.value);
  const today = new Date();
  const weeks = monthGrid(active.getFullYear(), active.getMonth(), firstDayOfWeek(lang));
  const title = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(active);
  const full = new Intl.DateTimeFormat(lang, { dateStyle: 'full' });
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short' });
  const go = (months: number): void => {
    open!.active = moveDay(active, { months });
    render(false);
  };
  const nav = (label: string, text: string, months: number): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'date-picker-nav', 'aria-label': label, title: label }, text);
    b.addEventListener('click', () => go(months));
    return b;
  };
  const cell = (d: Date): HTMLButtonElement => {
    const key = dayKey(d);
    const b = h(
      'button',
      {
        type: 'button',
        class: `date-picker-day${d.getMonth() !== active.getMonth() ? ' other' : ''}`,
        'aria-label': full.format(d),
        'aria-pressed': chosen && key === dayKey(chosen) ? 'true' : undefined,
        'aria-current': key === dayKey(today) ? 'date' : undefined,
        tabindex: key === dayKey(active) ? '0' : '-1',
        'data-day': key,
      },
      String(d.getDate()),
    );
    b.addEventListener('click', () => choose(d));
    return b;
  };
  const todayButton = h('button', { type: 'button', class: 'date-picker-today' }, t('datePicker.today'));
  todayButton.addEventListener('click', () => choose(today));
  picker.replaceChildren(
    h('div', { class: 'date-picker-head' }, nav(t('datePicker.previous'), '‹', -1), h('span', { class: 'date-picker-title', 'aria-live': 'polite' }, title), nav(t('datePicker.next'), '›', 1)),
    h('div', { class: 'date-picker-weekdays', 'aria-hidden': 'true' }, ...weeks[0]!.map((d) => h('span', {}, weekday.format(d)))),
    h('div', { class: 'date-picker-grid', role: 'group', 'aria-label': title }, ...weeks.flat().map(cell)),
    h('div', { class: 'date-picker-foot' }, todayButton),
  );
  if (focusGrid) picker.querySelector<HTMLElement>(`[data-day="${dayKey(active)}"]`)?.focus();
}

function place(): void {
  if (!open) return;
  const { input, picker } = open;
  const box = input.getBoundingClientRect();
  picker.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - picker.offsetWidth - 8))}px`;
  const below = window.innerHeight - box.bottom >= picker.offsetHeight + 8 || box.top < picker.offsetHeight + 8;
  picker.style.top = `${below ? box.bottom + 4 : box.top - picker.offsetHeight - 4}px`;
}

function show(input: HTMLInputElement, focusGrid: boolean): void {
  close(false);
  const picker = h('div', { class: 'date-picker', role: 'dialog', 'aria-label': t('datePicker.title') });
  picker.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    if (!(e.target as HTMLElement).classList.contains('date-picker-day')) return;
    const a = open.active;
    const week = (a.getDay() - (firstDayOfWeek(getLocale()) % 7) + 7) % 7;
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => moveDay(a, { days: -1 }),
      ArrowRight: () => moveDay(a, { days: 1 }),
      ArrowUp: () => moveDay(a, { days: -7 }),
      ArrowDown: () => moveDay(a, { days: 7 }),
      PageUp: () => moveDay(a, e.shiftKey ? { years: -1 } : { months: -1 }),
      PageDown: () => moveDay(a, e.shiftKey ? { years: 1 } : { months: 1 }),
      Home: () => moveDay(a, { days: -week }),
      End: () => moveDay(a, { days: 6 - week }),
    };
    const move = moves[e.key];
    if (!move || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    open.active = move();
    render(true);
  });
  // Inside a modal dialog, so as not to be behind it.
  (input.closest('dialog') ?? document.body).append(picker);
  open = { input, picker, active: fieldDay(input.value) ?? new Date() };
  render(focusGrid);
  place();
}

/** Show the calendar for every date field of the page (once). */
export function installDatePicker(root: Document = document): void {
  if (installed) return;
  installed = true;
  // The system picker opens on a press: this one opens instead, the field keeping the focus to be typed in.
  const press = (e: PointerEvent | MouseEvent): void => {
    if (open && !open.picker.contains(e.target as Node) && e.target !== open.input) close(false);
    if (!dateField(e.target) || e.button > 0) return;
    e.preventDefault();
    if (e.type !== 'pointerdown') return;
    e.target.focus({ preventScroll: true });
    if (open?.input === e.target) close(false);
    else show(e.target, false);
  };
  root.addEventListener('pointerdown', press, true);
  root.addEventListener('mousedown', press, true);
  root.addEventListener('click', (e) => dateField(e.target) && e.preventDefault(), true);
  root.addEventListener(
    'keydown',
    (e) => {
      if (!dateField(e.target)) return;
      if (e.key === 'ArrowDown' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        show(e.target, true);
      } else if (e.key === 'Escape' && open?.input === e.target) {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === 'Tab' && open?.input === e.target) close(false);
    },
    true,
  );
  window.addEventListener('resize', () => close(false));
  root.addEventListener('scroll', (e) => open && !open.picker.contains(e.target as Node) && place(), true);
}
