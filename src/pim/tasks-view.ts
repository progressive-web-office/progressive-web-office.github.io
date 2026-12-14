/**
 * TASK-002: the tasks view of the calendar — the task notes of the folder,
 * those to do by due date (late ones marked), then those done — to add a
 * task by its title, check it done or not, change it in a window, remove
 * it, and open its note.
 */
import { button, h } from '../app/dom';
import { t, type MessageKey } from '../i18n';
import type { StorageProvider } from '../fs';
import { saveTask, type Stored, type StoredTask } from './store';
import { TASK_STATUSES, type TaskStatus } from './vtodo';
import { askConfirm } from '../app/dialogs';

export interface TasksHost {
  provider: StorageProvider;
  /** Where its windows open. */
  element: HTMLElement;
  open(path: string): void;
  changed(paths: string[]): void;
  error(message: string): void;
  /** Draw the view again. */
  render(): void;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localIso = (d: Date): string => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const lang = (): string | undefined => document.documentElement.lang || undefined;
const isDone = (s: TaskStatus): boolean => s === 'completed' || s === 'cancelled';

/** Priorities offered: none, high (1), medium (5), low (9) — RFC 5545 §3.8.1.9. */
const PRIORITIES: [string, MessageKey][] = [
  ['', 'task.priority.none'],
  ['1', 'task.priority.high'],
  ['5', 'task.priority.medium'],
  ['9', 'task.priority.low'],
];

/** Whether a task is late: due before now (a day: before today). */
export function isLate(task: Pick<StoredTask, 'due' | 'status'>, now = new Date()): boolean {
  if (!task.due || isDone(task.status)) return false;
  return task.due.length === 10 ? task.due < dayKey(now) : task.due < localIso(now);
}

/** The tasks to do first — by due date (none last), priority, title — then those done, the last done first. */
export function sortTasks<T extends { item: StoredTask }>(tasks: T[]): { open: T[]; done: T[] } {
  const open = tasks.filter((s) => !isDone(s.item.status));
  const done = tasks.filter((s) => isDone(s.item.status));
  open.sort((a, b) => (a.item.due ?? '￿').localeCompare(b.item.due ?? '￿') || (a.item.priority ?? 10) - (b.item.priority ?? 10) || a.item.title.localeCompare(b.item.title));
  done.sort((a, b) => (b.item.completed ?? '').localeCompare(a.item.completed ?? '') || a.item.title.localeCompare(b.item.title));
  return { open, done };
}

export class TasksList {
  tasks: Stored<StoredTask>[] = [];

  constructor(private readonly host: TasksHost) {}

  /** The list of the tasks, with the field adding one. */
  view(): HTMLElement {
    const { open, done } = sortTasks(this.tasks);
    const input = h('input', { type: 'text', class: 'calendar-task-input', placeholder: t('task.new'), 'aria-label': t('task.new') });
    // Drawn again while one types (a task just saved): what is typed, and the focus, stay.
    const before = this.host.element.querySelector<HTMLInputElement>('.calendar-task-input');
    if (before) {
      input.value = before.value;
      if (document.activeElement === before) queueMicrotask(() => input.focus());
    }
    const form = h('form', { class: 'calendar-task-new' }, input, h('button', { type: 'submit' }, t('task.add')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      input.value = '';
      void this.store({ uid: '', title, status: 'needs-action' }, undefined, undefined, true);
    });
    const list = (items: Stored<StoredTask>[]): HTMLElement => h('ul', { class: 'calendar-task-list', role: 'list' }, ...items.map((s) => this.row(s)));
    return h(
      'div',
      { class: 'calendar-tasks' },
      form,
      open.length ? list(open) : h('p', { class: 'hint' }, t('task.none')),
      done.length ? h('details', { class: 'calendar-tasks-done' }, h('summary', {}, t('task.doneCount', { n: done.length })), list(done)) : '',
    );
  }

  private row(s: Stored<StoredTask>): HTMLElement {
    const task = s.item;
    const box = h('input', { type: 'checkbox', checked: isDone(task.status), 'aria-label': t('task.markDone', { title: task.title }) });
    box.addEventListener('change', () => void this.check(s, box.checked));
    const late = isLate(task);
    const due = task.due ? new Date(task.due.length === 10 ? `${task.due}T00:00` : task.due) : undefined;
    const dueText = due ? new Intl.DateTimeFormat(lang(), task.due!.length === 10 ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(due) : '';
    return h(
      'li',
      { class: `calendar-task${late ? ' late' : ''}${isDone(task.status) ? ' done' : ''}${task.status === 'cancelled' ? ' cancelled' : ''}` },
      box,
      task.priority && task.priority <= 4 ? h('span', { class: 'calendar-task-priority', title: t('task.priority.high') }, '!') : '',
      button(task.title || t('cal.untitled'), () => this.edit(s), { className: 'calendar-task-title' }),
      task.status === 'in-process' ? h('span', { class: 'calendar-task-status' }, task.percent !== undefined ? `${task.percent} %` : t('task.status.in-process')) : '',
      dueText ? h('span', { class: 'calendar-task-due' }, late ? `${dueText} · ${t('task.late')}` : dueText) : '',
      task.list ? h('span', { class: 'hint calendar-task-list-name' }, task.list) : '',
    );
  }

  /** Checked done (its completion time kept) or not done. */
  async check(s: Stored<StoredTask>, done: boolean): Promise<void> {
    const { completed: _completed, ...task } = s.item;
    if (done) await this.store({ ...task, status: 'completed', completed: localIso(new Date()), ...(task.percent !== undefined ? { percent: 100 } : {}) }, s);
    else {
      const { percent, ...rest } = task;
      await this.store({ ...rest, status: 'needs-action', ...(percent !== undefined && percent < 100 ? { percent } : {}) }, s);
    }
  }

  /** The window of a task: a new one, or one of the folder. */
  edit(stored?: Stored<StoredTask>): void {
    const x: Partial<StoredTask> = stored?.item ?? {};
    const title = h('input', { type: 'text', value: x.title ?? '', 'aria-label': t('cal.titleField'), placeholder: t('cal.titleField'), class: 'calendar-field-title' });
    const dueDate = h('input', { type: 'date', value: x.due?.slice(0, 10) ?? '', 'aria-label': t('task.dueDate') });
    const dueTime = h('input', { type: 'time', value: x.due && x.due.length > 10 ? x.due.slice(11, 16) : '', 'aria-label': t('task.dueTime') });
    const status = h('select', { 'aria-label': t('task.status') }, ...TASK_STATUSES.map((st) => h('option', { value: st }, t(`task.status.${st}` as MessageKey))));
    status.value = x.status ?? 'needs-action';
    const priority = h(
      'select',
      { 'aria-label': t('task.priority') },
      ...PRIORITIES.map(([v, key]) => h('option', { value: v }, t(key))),
      ...(x.priority && !PRIORITIES.some(([v]) => v === String(x.priority)) ? [h('option', { value: String(x.priority) }, String(x.priority))] : []),
    );
    priority.value = x.priority ? String(x.priority) : '';
    const lists = h('datalist', { id: 'calendar-task-lists' }, ...[...new Set(this.tasks.map((s) => s.item.list).filter((l): l is string => !!l))].map((l) => h('option', { value: l })));
    const list = h('input', { type: 'text', value: x.list ?? '', 'aria-label': t('task.list'), list: 'calendar-task-lists' });
    const description = h('textarea', { rows: '4', 'aria-label': t('cal.description') });
    description.value = stored ? stored.text.slice(stored.text.indexOf('\n---\n') + 5).trim() : '';
    const dialog = h('dialog', { class: 'dialog calendar-dialog', 'aria-labelledby': 'calendar-task-dialog-title' });
    const close = (): void => {
      dialog.close();
      dialog.remove();
    };
    const save = (): void => {
      const st = status.value as TaskStatus;
      const due = dueDate.value ? (dueTime.value ? `${dueDate.value}T${dueTime.value}` : dueDate.value) : undefined;
      const { due: _due, completed, priority: _p, list: _l, ...kept } = x;
      const task: StoredTask = {
        ...kept,
        uid: x.uid ?? '',
        title: title.value.trim() || t('cal.untitled'),
        status: st,
        ...(due ? { due } : {}),
        // Done now: its time kept; no longer done: forgotten.
        ...(st === 'completed' ? { completed: completed ?? localIso(new Date()) } : {}),
        ...(priority.value ? { priority: Number(priority.value) } : {}),
        ...(list.value.trim() ? { list: list.value.trim() } : {}),
        ...(!stored && description.value.trim() ? { description: description.value.trim() } : {}),
      };
      close();
      void this.store(task, stored, stored ? description.value : undefined);
    };
    const remove = async (): Promise<void> => {
      if (!stored || !(await askConfirm(t('task.deleteConfirm', { title: x.title ?? '' })))) return;
      close();
      try {
        await this.host.provider.remove(stored.path);
        this.tasks = this.tasks.filter((s) => s !== stored);
        this.host.render();
        this.host.changed([stored.path]);
      } catch (err) {
        this.host.error((err as Error).message);
      }
    };
    const field = (label: string, ...inputs: (HTMLElement | string)[]): HTMLElement => h('label', { class: 'calendar-field' }, h('span', {}, label), h('span', { class: 'calendar-inputs' }, ...inputs));
    dialog.append(
      h('h2', { id: 'calendar-task-dialog-title' }, stored ? t('task.editTitle') : t('task.newTitle')),
      title,
      field(t('task.due'), dueDate, dueTime),
      field(t('task.status'), status),
      field(t('task.priority'), priority),
      field(t('task.list'), list, lists),
      field(t('cal.description'), description),
      h(
        'div',
        { class: 'dialog-actions' },
        stored && this.host.provider.capabilities.remove !== false ? button(t('cal.delete'), () => void remove(), { className: 'danger' }) : '',
        stored
          ? button(t('cal.openNote'), () => {
              close();
              this.host.open(stored.path);
            })
          : '',
        button(t('common.cancel'), close),
        button(t('cal.save'), save, { className: 'primary' }),
      ),
    );
    dialog.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      close();
    });
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.target as HTMLElement).tagName === 'INPUT') {
        ev.preventDefault();
        save();
      }
    });
    this.host.element.append(dialog);
    dialog.showModal();
    title.focus();
  }

  /** Write a task to its note (`body` replaces its text), and draw the list again. */
  async store(task: StoredTask, at?: Stored<StoredTask>, body?: string, focusNew = false): Promise<void> {
    try {
      const saved = await saveTask(this.host.provider, task, at, body);
      this.tasks = [...this.tasks.filter((s) => s.path !== saved.path), saved];
      this.host.render();
      if (focusNew) this.host.element.querySelector<HTMLInputElement>('.calendar-task-input')?.focus();
      this.host.changed([saved.path]);
    } catch (err) {
      this.host.error((err as Error).message);
    }
  }
}
