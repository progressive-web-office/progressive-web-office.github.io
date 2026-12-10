import { describe, expect, it } from 'vitest';
import { mergeEvent, occurrences, readCalendar, vtimezone, writeCalendar, type CalEvent } from '../src/pim/ical';
import { eventNote, eventOfNote } from '../src/pim/notes';
import { storedToWall, userZone, wallTime, wallToStored, wallToUtc, zonedToUtc } from '../src/pim/time';

// CAL-008..CAL-010: times kept in UTC, shown in local time; repetitions in the event's zone.

/** A moment in UTC as the wall time the events keep here, whatever the zone of the tests. */
const here = (utc: string): string => wallTime(Date.parse(utc));

describe('CAL-008 times kept in UTC, shown and entered in local time', () => {
  it('converts wall times of a zone to UTC and back, across daylight saving changes', () => {
    expect(wallToStored('2026-10-05T09:00', 'Europe/Paris')).toBe('2026-10-05T07:00:00Z');
    expect(wallToStored('2026-01-15T09:00', 'Europe/Paris')).toBe('2026-01-15T08:00:00Z');
    expect(wallToStored('2026-01-15T09:00', 'America/New_York')).toBe('2026-01-15T14:00:00Z');
    expect(storedToWall('2026-10-05T07:00:00Z', 'Europe/Paris')).toBe('2026-10-05T09:00');
    expect(storedToWall('2026-10-05T07:00:00Z', 'Asia/Tokyo')).toBe('2026-10-05T16:00');
    expect(storedToWall('2026-10-05T09:00+02:00', 'UTC')).toBe('2026-10-05T07:00');
    // A time written without a zone is a wall time already.
    expect(storedToWall('2026-10-05T09:00', 'Asia/Tokyo')).toBe('2026-10-05T09:00');
    // 02:30 does not exist in Paris on 29 March 2026: taken after the change (03:30 CEST).
    expect(wallTime(zonedToUtc(2026, 3, 29, 2, 30, 0, 'Europe/Paris'), 'Europe/Paris')).toBe('2026-03-29T03:30');
    // 02:30 happens twice on 25 October 2026: the first one (CEST).
    expect(new Date(wallToUtc('2026-10-25T02:30', 'Europe/Paris')).toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('writes an event note in UTC with its time zone, and reads it back in local time', () => {
    const event: CalEvent = { uid: 'k@pwo', title: 'Kick-off', start: '2026-10-05T09:00', end: '2026-10-05T10:30', allDay: false, exceptions: ['2026-10-12T09:00'] };
    const text = eventNote({ ...event, timeZone: 'Europe/Paris' });
    expect(text).toContain(`start: ${wallToStored('2026-10-05T09:00')}\nend: ${wallToStored('2026-10-05T10:30')}\ntime zone: Europe/Paris\n`);
    expect(text).toContain(`exceptions:\n  - ${wallToStored('2026-10-12T09:00')}\n`);
    expect(text).not.toMatch(/start: "/);
    expect(eventOfNote(text)).toEqual({ ...event, timeZone: 'Europe/Paris' });
    // A new event gets the user's zone.
    expect(eventNote(event)).toContain(`time zone: ${userZone()}\n`);
    // Whole days stay dates, without a zone.
    const day = eventNote({ uid: 'd@pwo', title: 'Holiday', start: '2026-11-01', end: '2026-11-02', allDay: true });
    expect(day).toContain('start: 2026-11-01\nend: 2026-11-02\nall day: true\n');
    expect(day).not.toContain('time zone');
  });

  it('reads a note in UTC in the reader’s local time, and an older note without a zone as local time', () => {
    const utc = '---\ntype: "[[Event]]"\ntitle: Call\nstart: 2026-10-05T07:00:00Z\nend: 2026-10-05T07:30:00Z\ntime zone: Europe/Paris\n---\n';
    expect(eventOfNote(utc)).toMatchObject({ start: here('2026-10-05T07:00:00Z'), end: here('2026-10-05T07:30:00Z'), timeZone: 'Europe/Paris' });
    const old = '---\ntype: "[[Event]]"\ntitle: Call\nstart: 2026-10-05T09:00\n---\n';
    expect(eventOfNote(old)).toMatchObject({ start: '2026-10-05T09:00', allDay: false });
    // Written again: in UTC.
    expect(eventNote(eventOfNote(old)!, old)).toContain(`start: ${wallToStored('2026-10-05T09:00')}\n`);
  });
});

describe('CAL-009 repetitions in the event’s time zone, occurrences moved or cancelled', () => {
  it('keeps an event repeated at 09:00 in New York at 09:00 there when its clocks change', () => {
    // Weekly on Mondays at 09:00 New York; daylight saving time begins there on 8 March 2026.
    const start = wallTime(Date.parse('2026-03-02T14:00:00Z'));
    const weekly = { start, recurrence: 'FREQ=WEEKLY;COUNT=3', timeZone: 'America/New_York' };
    const got = occurrences(weekly, '2026-03-01', '2026-03-31').map((s) => new Date(wallToUtc(s)).toISOString());
    expect(got).toEqual(['2026-03-02T14:00:00.000Z', '2026-03-09T13:00:00.000Z', '2026-03-16T13:00:00.000Z']);
    // The same, seen from Tokyo (no daylight saving time).
    const fromTokyo = { ...weekly, start: wallTime(Date.parse('2026-03-02T14:00:00Z'), 'Asia/Tokyo') };
    expect(occurrences(fromTokyo, '2026-03-01', '2026-03-31', 'Asia/Tokyo').map((s) => wallToStored(s, 'Asia/Tokyo'))).toEqual(['2026-03-02T14:00:00Z', '2026-03-09T13:00:00Z', '2026-03-16T13:00:00Z']);
  });

  it('reads an occurrence moved on its own, and a cancelled one, from iCalendar', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:w@example.org',
      'RECURRENCE-ID:20261012T070000Z',
      'DTSTART:20261013T120000Z',
      'DTEND:20261013T130000Z',
      'SUMMARY:Weekly',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:w@example.org',
      'DTSTART:20261005T070000Z',
      'DTEND:20261005T080000Z',
      'RRULE:FREQ=WEEKLY;COUNT=4',
      'SUMMARY:Weekly',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:w@example.org',
      'RECURRENCE-ID:20261019T070000Z',
      'DTSTART:20261019T070000Z',
      'STATUS:CANCELLED',
      'SUMMARY:Weekly',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = readCalendar(ics);
    expect(events).toHaveLength(1);
    const [weekly] = events;
    expect(weekly).toMatchObject({ uid: 'w@example.org', start: here('2026-10-05T07:00:00Z'), exceptions: [here('2026-10-19T07:00:00Z')], moved: [{ from: here('2026-10-12T07:00:00Z'), start: here('2026-10-13T12:00:00Z'), end: here('2026-10-13T13:00:00Z') }] });
    expect(occurrences(weekly!, '2026-10-01', '2026-11-01')).toEqual([here('2026-10-05T07:00:00Z'), here('2026-10-13T12:00:00Z'), here('2026-10-26T07:00:00Z')]);
    // Kept in the note, in UTC, and read back.
    const note = eventNote(weekly!);
    expect(note).toContain(`moved:\n  - 2026-10-12T07:00:00Z=2026-10-13T12:00:00Z/2026-10-13T13:00:00Z\n`);
    expect(eventOfNote(note)).toMatchObject({ moved: weekly!.moved, exceptions: weekly!.exceptions });
    // And written back as an occurrence of its own.
    const back = readCalendar(writeCalendar([weekly!]));
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ moved: weekly!.moved });
  });
});

describe('CAL-010 repeating events written with their time zone', () => {
  const weekly: CalEvent = { uid: 'z@pwo', title: 'Stand-up', start: wallTime(Date.parse('2026-03-02T14:00:00Z')), end: wallTime(Date.parse('2026-03-02T14:15:00Z')), allDay: false, recurrence: 'FREQ=WEEKLY', timeZone: 'America/New_York' };

  it('writes TZID times and a VTIMEZONE built from the browser’s data; single events in UTC', () => {
    const text = writeCalendar([weekly, { uid: 'one@pwo', title: 'Once', start: '2026-10-05T09:00', allDay: false, timeZone: 'Europe/Paris' }]);
    expect(text).toContain('DTSTART;TZID=America/New_York:20260302T090000');
    expect(text).toContain('DTEND;TZID=America/New_York:20260302T091500');
    expect(text).toMatch(/BEGIN:VTIMEZONE\r\nTZID:America\/New_York\r\n/);
    expect(text).toContain(`DTSTART:${wallToStored('2026-10-05T09:00').replace(/[-:]/g, '')}`);
    expect(text).not.toContain('TZID=Europe/Paris');
    // Read back: the same event, its zone kept.
    expect(readCalendar(text)[0]).toEqual(weekly);
  });

  it('describes the changes of offset of a zone', () => {
    const tz = vtimezone('America/New_York', 2026, 2026);
    expect(tz).toContain('BEGIN:DAYLIGHT\r\nDTSTART:20260308T020000\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\n');
    expect(tz).toContain('BEGIN:STANDARD\r\nDTSTART:20261101T020000\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\n');
    expect(vtimezone('Asia/Tokyo', 2026, 2026)).toContain('TZOFFSETFROM:+0900\r\nTZOFFSETTO:+0900');
  });

  it('writes back into a server’s calendar, adding the VTIMEZONE it lacks, keeping its moved occurrences', () => {
    const raw = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:z@pwo', 'RECURRENCE-ID:20260309T130000Z', 'DTSTART:20260310T130000Z', 'SUMMARY:Stand-up', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:z@pwo', 'DTSTART:20260302T140000Z', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Stand-up', 'X-KEEP:me', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
    const merged = mergeEvent(raw, { ...weekly, title: 'Daily stand-up' });
    // The master event is the one changed, not the moved occurrence.
    expect(merged).toContain('RECURRENCE-ID:20260309T130000Z\r\nDTSTART:20260310T130000Z\r\nSUMMARY:Stand-up\r\n');
    expect(merged).toContain('SUMMARY:Daily stand-up');
    expect(merged).toContain('X-KEEP:me');
    expect(merged).toContain('DTSTART;TZID=America/New_York:20260302T090000');
    expect(merged.match(/BEGIN:VTIMEZONE/g)).toHaveLength(1);
    expect(merged.indexOf('BEGIN:VTIMEZONE')).toBeLessThan(merged.indexOf('BEGIN:VEVENT'));
  });
});
