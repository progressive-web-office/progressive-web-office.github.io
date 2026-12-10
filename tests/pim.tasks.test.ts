import { describe, expect, it } from 'vitest';
import { MemoryProvider, readText } from '../src/fs';
import { readCalendar, writeCalendar } from '../src/pim/ical';
import { isTaskNote, taskNote, taskOfNote, taskPath } from '../src/pim/notes';
import { loadTasks, saveTask } from '../src/pim/store';
import { wallTime } from '../src/pim/time';
import { mergeTask, readTasks, writeTask, type CalTask } from '../src/pim/vtodo';

// TASK-001, TASK-003: tasks as notes, and as iCalendar to-dos.

/** A moment as the local wall time the tasks keep, whatever the time zone of the tests. */
const local = (iso: string): string => wallTime(Date.parse(iso));

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Server//EN',
  'BEGIN:VTODO',
  'UID:report@server',
  'DTSTAMP:20261001T080000Z',
  'SUMMARY:Send the report\\, signed',
  'DESCRIPTION:Two pages.\\nWith the figures.',
  'DUE:20261007T150000Z',
  'DTSTART;VALUE=DATE:20261005',
  'STATUS:IN-PROCESS',
  'PRIORITY:1',
  'PERCENT-COMPLETE:40',
  'CATEGORIES:work,urgent',
  'RELATED-TO:project@server',
  'X-APPLE-SORT-ORDER:12',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT1H',
  'END:VALARM',
  'END:VTODO',
  'BEGIN:VTODO',
  'UID:milk@server',
  'SUMMARY:Milk',
  'DUE;VALUE=DATE:20261006',
  'STATUS:COMPLETED',
  'COMPLETED:20261006T081500Z',
  'END:VTODO',
  'BEGIN:VEVENT',
  'UID:standup@server',
  'DTSTART:20261005T070000Z',
  'SUMMARY:Stand-up',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n');

describe('TASK-003 iCalendar to-dos', () => {
  it('reads the to-dos of a calendar, its events left to the events', () => {
    const [report, milk, ...rest] = readTasks(ICS);
    expect(rest).toEqual([]);
    expect(report).toEqual({
      uid: 'report@server',
      title: 'Send the report, signed',
      description: 'Two pages.\nWith the figures.',
      due: local('2026-10-07T15:00:00Z'),
      start: '2026-10-05',
      status: 'in-process',
      priority: 1,
      percent: 40,
      categories: ['work', 'urgent'],
    });
    expect(milk).toEqual({ uid: 'milk@server', title: 'Milk', due: '2026-10-06', status: 'completed', completed: local('2026-10-06T08:15:00Z') });
    // The events read only the events.
    expect(readCalendar(ICS).map((e) => e.uid)).toEqual(['standup@server']);
  });

  it('writes to-dos that read back the same, times in UTC', () => {
    const task: CalTask = { uid: 't1', title: 'Call; back', due: local('2026-10-07T15:00:00Z'), status: 'needs-action', priority: 5, categories: ['home'], description: 'At noon,\nor later.' };
    const text = writeTask(task, new Date('2026-10-01T08:00:00Z'));
    expect(text).toContain('BEGIN:VTODO\r\nUID:t1\r\nDTSTAMP:20261001T080000Z\r\n');
    expect(text).toContain('DUE:20261007T150000Z\r\n');
    expect(text).toContain('SUMMARY:Call\\; back\r\n');
    expect(text).toContain('STATUS:NEEDS-ACTION\r\n');
    expect(readTasks(`BEGIN:VCALENDAR\r\n${text}\r\nEND:VCALENDAR\r\n`)).toEqual([task]);
    const done: CalTask = { uid: 't2', title: 'Done', due: '2026-10-06', status: 'completed', completed: local('2026-10-06T08:15:00Z'), percent: 100 };
    expect(writeTask(done)).toContain('DUE;VALUE=DATE:20261006\r\n');
    expect(writeTask(done)).toContain('COMPLETED:20261006T081500Z\r\n');
    // Exported with the events, in one calendar.
    const both = writeCalendar([{ uid: 'e1', title: 'Event', start: '2026-10-05', allDay: true }], new Date(), [writeTask(task)]);
    expect(readCalendar(both).map((e) => e.uid)).toEqual(['e1']);
    expect(readTasks(both).map((x) => x.uid)).toEqual(['t1']);
  });

  it('writes a changed to-do back into its calendar, keeping what it does not read', () => {
    const [report] = readTasks(ICS);
    const out = mergeTask(ICS, { ...report!, title: 'Send the report', status: 'completed', completed: local('2026-10-06T09:00:00Z'), percent: 100 }, new Date('2026-10-06T09:00:00Z'));
    expect(out).toContain('SUMMARY:Send the report\r\n');
    expect(out).toContain('STATUS:COMPLETED\r\n');
    expect(out).toContain('COMPLETED:20261006T090000Z\r\n');
    expect(out).toContain('PERCENT-COMPLETE:100\r\n');
    expect(out).not.toContain('PERCENT-COMPLETE:40');
    expect(out).toContain('RELATED-TO:project@server\r\n');
    expect(out).toContain('X-APPLE-SORT-ORDER:12\r\n');
    expect(out).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT1H\r\nEND:VALARM\r\n');
    // The other components unchanged.
    expect(out).toContain('BEGIN:VTODO\r\nUID:milk@server\r\nSUMMARY:Milk\r\n');
    expect(out).toContain('BEGIN:VEVENT\r\nUID:standup@server\r\n');
    expect(readTasks(out)[0]).toMatchObject({ title: 'Send the report', status: 'completed', percent: 100 });
  });
});

describe('TASK-001 tasks as notes', () => {
  it('writes a task as a note, its times in UTC, and reads it back', () => {
    const task: CalTask & { list?: string } = { uid: 't1', title: 'Send the report', due: local('2026-10-07T15:00:00Z'), start: '2026-10-05', status: 'in-process', priority: 1, percent: 40, categories: ['work'], description: 'Two pages.', list: 'Work' };
    const text = taskNote(task);
    expect(text).toBe('---\ntitle: Send the report\ntype: "[[Task]]"\nstatus: in-process\ndue: 2026-10-07T15:00:00Z\nstart: 2026-10-05\npriority: 1\npercent: 40\nlist: Work\ntags:\n  - work\nuid: t1\n---\n\nTwo pages.\n');
    expect(isTaskNote(text)).toBe(true);
    expect(taskOfNote(text)).toEqual(task);
    expect(taskPath('Tasks', task)).toBe('Tasks/Send the report.md');
  });

  it('keeps the other properties and the text of its note, and reads what a person wrote', () => {
    const note = '---\ntitle: Water the plants\ntype: "[[Task]]"\nproject: "[[Home]]"\ndue: 2026-10-08\n---\n\nThe ferns first.\n';
    const task = taskOfNote(note)!;
    expect(task).toEqual({ uid: '', title: 'Water the plants', status: 'needs-action', due: '2026-10-08', description: 'The ferns first.' });
    const done = taskNote({ ...task, uid: 'w1', status: 'completed', completed: local('2026-10-08T07:30:00Z') }, note);
    expect(done).toBe('---\ntitle: Water the plants\ntype: "[[Task]]"\nproject: "[[Home]]"\ndue: 2026-10-08\nstatus: completed\ncompleted: 2026-10-08T07:30:00Z\nuid: w1\n---\n\nThe ferns first.\n');
    // Not a task: an event, a plain note.
    expect(taskOfNote('---\ntitle: x\ntype: "[[Event]]"\nstart: 2026-10-05\n---\n')).toBeUndefined();
    expect(isTaskNote('# Just a note\n\n- [ ] an item\n')).toBe(false);
  });

  it('keeps tasks in the tasks folder', async () => {
    const provider = new MemoryProvider('memory', 'Notes', { 'Tasks/Milk.md': '---\ntitle: Milk\ntype: "[[Task]]"\n---\n', 'Tasks/Not a task.md': '# Hello\n' });
    const saved = await saveTask(provider, { uid: '', title: 'Bread', status: 'needs-action', due: '2026-10-09' });
    expect(saved.path).toBe('Tasks/Bread.md');
    expect(saved.item.uid).toMatch(/@pwo$/);
    expect((await loadTasks(provider)).map((s) => s.item.title).sort()).toEqual(['Bread', 'Milk']);
    // Changed: the same note, its text kept.
    await provider.write('Tasks/Bread.md', new Blob([`${saved.text}Wholemeal.\n`]));
    const [bread] = (await loadTasks(provider)).filter((s) => s.item.title === 'Bread');
    await saveTask(provider, { ...bread!.item, status: 'completed' }, bread);
    expect(await readText(provider, 'Tasks/Bread.md')).toMatch(/status: completed\n[\s\S]*Wholemeal\.\n$/);
  });
});
