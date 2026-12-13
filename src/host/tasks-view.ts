import { h } from '../app/dom';
import { taskDone } from '../document/model';
import { markdownTasks, type MarkdownTask } from '../folder/markdown-tasks';
import { noteTags } from '../folder/tags';
import { t } from '../i18n';

/** EMBED-029: the host defines and enforces the scope on every operation. */
export interface TasksHost {
  notes(): Promise<string[]>;
  read(path: string): Promise<{text: string; revision?: string}>;
  write(path: string, text: string, revision?: string): Promise<{ok: true; revision?: string} | {ok: false; code: string}>;
  open(path: string, line?: number): void;
  changed?(listener: () => void): () => void;
}

interface Group {
  path: string;
  tags: string[];
  tasks: MarkdownTask[];
}

export class TasksView {
  private readonly filter = h('input', {type: 'search', 'aria-label': t('hosttasks.filter'), placeholder: t('hosttasks.filter')});
  private readonly list = h('div');
  private readonly status = h('p', {role: 'status'});
  private readonly panel = h('section', {class: 'host-tasks', 'aria-label': t('hosttasks.title')}, this.filter, this.list, this.status);
  private readonly unsubscribe?: () => void;
  private groups: Group[] = [];
  private generation = 0;
  private closed = false;
  private busy = false;

  constructor(element: HTMLElement, private readonly host: TasksHost) {
    element.append(this.panel);
    this.filter.addEventListener('input', () => this.draw());
    this.unsubscribe = host.changed?.(() => void this.refresh());
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.closed) return;
    const generation = ++this.generation;
    this.groups = [];
    this.list.replaceChildren();
    this.status.textContent = t('hosttasks.loading');
    const groups: Group[] = [];
    let incomplete = false;
    try {
      const paths = await this.host.notes();
      for (const path of new Set(paths)) {
        if (generation !== this.generation) return;
        try {
          const {text} = await this.host.read(path);
          const tasks = markdownTasks(text);
          if (tasks.length) groups.push({path, tags: noteTags(text).map(tag => tag.toLowerCase()), tasks});
        } catch { incomplete = true; }
      }
    } catch { incomplete = true; }
    if (generation !== this.generation) return;
    this.groups = groups;
    this.draw();
    this.status.textContent = incomplete ? t('hosttasks.unavailable') : '';
  }

  private draw(): void {
    const words = this.filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const sections: HTMLElement[] = [];
    for (const group of this.groups) {
      const tasks = group.tasks.filter(task => words.every(word => word.startsWith('#')
        ? group.tags.includes(word.slice(1))
        : (group.path + ' ' + task.text).toLowerCase().includes(word)));
      if (!tasks.length) continue;
      tasks.sort((a,b) => Number(taskDone(a.state)) - Number(taskDone(b.state)));
      const rows = tasks.map(task => {
        const check = h('input', {type: 'checkbox', 'aria-label': task.text || t('hosttasks.title'), disabled: this.busy});
        check.checked = taskDone(task.state);
        check.addEventListener('change', () => {
          check.checked = taskDone(task.state);
          void this.act(group, task, true);
        });
        const link = h('button', {type:'button', disabled:this.busy}, task.text || t('hosttasks.title'));
        link.addEventListener('click', () => void this.act(group, task, false));
        return h('li', {}, check, h('span', {class:'host-task-state'}, `[${task.state}]`), link);
      });
      sections.push(h('section', {}, h('h3', {}, group.path), h('ul', {}, ...rows)));
    }
    this.list.replaceChildren(...(sections.length ? sections : [h('p', {}, t('hosttasks.empty'))]));
  }

  private async act(group: Group, task: MarkdownTask, toggle: boolean): Promise<void> {
    if (this.closed || this.busy || !this.groups.includes(group)) return;
    const generation = this.generation;
    this.busy = true;
    let message = '';
    try {
      const paths = await this.host.notes();
      if (generation !== this.generation) return;
      if (!paths.includes(group.path)) { message = t('hosttasks.refused'); return; }
      const note = await this.host.read(group.path);
      if (generation !== this.generation) return;
      const current = markdownTasks(note.text).find(item => item.line === task.line);
      if (!current || current.text !== task.text || current.state !== task.state) { message = t('hosttasks.conflict'); return; }
      if (!toggle) {
        this.host.open(group.path, current.line);
        return;
      }
      const next = taskDone(current.state) ? ' ' : 'x';
      const text = note.text.slice(0, current.offset) + next + note.text.slice(current.offset + 1);
      const result = await this.host.write(group.path, text, note.revision);
      if (!result.ok) message = t(result.code === 'conflict' ? 'hosttasks.conflict' : 'hosttasks.refused');
    } catch { message = t('hosttasks.refused'); }
    finally {
      this.busy = false;
      if (generation === this.generation && (toggle || message)) {
        const expected = this.generation + 1;
        await this.refresh();
        if (message && expected === this.generation) this.status.textContent = message;
      } else if (generation !== this.generation && !this.closed) this.draw();
    }
  }

  destroy(): void {
    this.closed = true;
    this.generation++;
    this.unsubscribe?.();
    this.groups = [];
    this.filter.value = '';
    this.list.replaceChildren();
    this.panel.remove();
  }
}
