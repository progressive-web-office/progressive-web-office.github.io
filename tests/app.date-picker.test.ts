import { describe, expect, it } from 'vitest';
import { dayKey, fieldDay, monthGrid, moveDay, withDay } from '../src/app/date-picker-model';

// NOTE-012: a month calendar for the date fields.

describe('NOTE-012 date picker model', () => {
  it('lays out a month in whole weeks from the first day of the week', () => {
    // March 2026 starts on a Sunday.
    const monday = monthGrid(2026, 2, 1);
    expect(monday).toHaveLength(6);
    expect(monday[0]!.map(dayKey)).toEqual(['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01']);
    expect(monday[5]![6]!.getDate()).toBe(5);
    const sunday = monthGrid(2026, 2, 7);
    expect(dayKey(sunday[0]![0]!)).toBe('2026-03-01');
    expect(sunday.flat().every((d, i, all) => i === 0 || d.getTime() > all[i - 1]!.getTime())).toBe(true);
  });

  it('moves by days, weeks, months and years, keeping a valid day', () => {
    const d = new Date(2026, 0, 31);
    expect(dayKey(moveDay(d, { days: 1 }))).toBe('2026-02-01');
    expect(dayKey(moveDay(d, { days: -7 }))).toBe('2026-01-24');
    // The 31st of January, a month later: the last day of February.
    expect(dayKey(moveDay(d, { months: 1 }))).toBe('2026-02-28');
    expect(dayKey(moveDay(new Date(2024, 1, 29), { years: 1 }))).toBe('2025-02-28');
  });

  it('reads the day of a field and writes a day into it, keeping the time', () => {
    expect(dayKey(fieldDay('2026-10-15')!)).toBe('2026-10-15');
    expect(dayKey(fieldDay('2026-10-15T09:30')!)).toBe('2026-10-15');
    expect(fieldDay('')).toBeUndefined();
    expect(fieldDay('not a date')).toBeUndefined();
    const day = new Date(2026, 11, 3);
    expect(withDay('date', '', day)).toBe('2026-12-03');
    expect(withDay('datetime-local', '2026-10-15T09:30', day)).toBe('2026-12-03T09:30');
    expect(withDay('datetime-local', '', day)).toBe('2026-12-03T00:00');
  });
});

describe('NOTE-012 date picker view', () => {
  it('shows the month in the language of the interface, from its first day of the week', async () => {
    const { installDatePicker } = await import('../src/app/date-picker');
    const { setLocale } = await import('../src/i18n');
    setLocale('fr');
    installDatePicker();
    const input = document.createElement('input');
    input.type = 'date';
    input.value = '2026-10-15';
    document.body.append(input);
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
    const picker = document.querySelector('.date-picker')!;
    expect(picker.getAttribute('aria-label')).toBe('Choisir une date');
    expect(picker.querySelector('.date-picker-title')!.textContent).toBe('octobre 2026');
    expect(picker.querySelector('.date-picker-weekdays span')!.textContent).toBe('lun.');
    expect(picker.querySelector('[aria-pressed="true"]')!.textContent).toBe('15');
    setLocale('en');
  });
});
