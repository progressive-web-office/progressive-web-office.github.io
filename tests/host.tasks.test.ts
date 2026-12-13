import { describe, expect, it, vi } from 'vitest';
import { TasksView, type TasksHost } from '../src/host/tasks-view';

function fixture() {
  let text = '---\r\ntags: [Lab]\r\nsample: |\r\n  - [ ] YAML\r\n---\r\n~~~md\r\n- [ ] Example\r\n~~~\r\n- [X] Finished\r\n1. [/] In progress';
  const original = text;
  let changed: (() => void) | undefined;
  const unsubscribe = vi.fn();
  const host = {
    notes: vi.fn(async () => ['Team.md']),
    read: vi.fn(async () => ({text, revision:'opaque/alfa'})),
    write: vi.fn<TasksHost['write']>(async (_, source) => { text = source; return {ok:true}; }),
    open: vi.fn(),
    changed: (fn: () => void) => { changed = fn; return unsubscribe; }
  };
  const root = document.createElement('main');
  document.body.replaceChildren(root);
  const view = new TasksView(root, host);
  const buttons = () => [...root.querySelectorAll('button')];
  const checkbox = () => root.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  return {root,host,view,original,buttons,checkbox,unsubscribe, changed: () => changed!()};
}

describe('EMBED-029 hosted Markdown tasks', () => {
  it('groups actual tasks, preserves their state, opens at a one-based line and replaces only the marker', async () => {
    const f = fixture();
    await f.view.refresh();
    expect(f.buttons().map(b => b.textContent)).toEqual(['In progress','Finished']);
    expect(f.root.textContent).toContain('[/]');
    f.buttons()[0]!.click();
    await vi.waitFor(() => expect(f.host.open).toHaveBeenCalledWith('Team.md',10));
    f.checkbox().click();
    await vi.waitFor(() => expect(f.host.write).toHaveBeenCalledWith('Team.md',f.original.replace('[/]', '[x]'),'opaque/alfa'));
    f.view.destroy();
    expect(f.unsubscribe).toHaveBeenCalledOnce();
  });

  it('recognises quoted and nested list tasks but never code or HTML examples', async () => {
    const f = fixture();
    f.host.read.mockResolvedValue({text:'    - [ ] indented code\n\n<!--\n- [ ] comment\n-->\n\n> - [ ] quoted\n>   - [x] nested',revision:'r'});
    await f.view.refresh();
    expect(f.buttons().map(b=>b.textContent)).toEqual(['quoted','nested']);
  });

  it('rereads on a host conflict without retrying the write', async () => {
    const f = fixture();
    await f.view.refresh();
    f.host.write.mockResolvedValueOnce({ok:false,code:'conflict'});
    f.checkbox().click();
    await vi.waitFor(() => expect(f.root.querySelector('[role=status]')?.textContent).toMatch(/changed/i));
    expect(f.host.write).toHaveBeenCalledTimes(1);
    expect(f.checkbox().checked).toBe(false);
  });

  it('filters words and note tags together', async () => {
    const f = fixture();
    await f.view.refresh();
    const filter = f.root.querySelector<HTMLInputElement>('[type=search]')!;
    filter.value = '#lab prog';
    filter.dispatchEvent(new Event('input'));
    expect(f.buttons().map(b=>b.textContent)).toEqual(['In progress']);
    filter.value = '#other';
    filter.dispatchEvent(new Event('input'));
    expect(f.buttons()).toHaveLength(0);
  });

  it('never retries a refused write or writes a changed task', async () => {
    const f = fixture();
    await f.view.refresh();
    f.host.write.mockResolvedValueOnce({ok:false,code:'refused'});
    f.checkbox().click();
    await vi.waitFor(() => expect(f.root.querySelector('[role=status]')?.textContent).toMatch(/refus/i));
    f.host.read.mockResolvedValue({text:f.original.replace('In progress','Replacement'),revision:'beta'});
    f.checkbox().click();
    await vi.waitFor(() => expect(f.root.textContent).toContain('Replacement'));
    expect(f.host.write).toHaveBeenCalledTimes(1);
  });

  it('drops stale reads and ignores actions after the scope changes or the view closes', async () => {
    const f = fixture();
    await f.view.refresh();
    const old = f.buttons()[0]!;
    f.host.notes.mockResolvedValue([]);
    old.click();
    await vi.waitFor(() => expect(f.buttons()).toHaveLength(0));
    expect(f.host.open).not.toHaveBeenCalled();
    let finish!: (paths:string[])=>void;
    f.host.notes.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
    const pending = f.view.refresh();
    f.view.destroy();
    finish(['Team.md']);
    await pending;
    expect(f.root.textContent).toBe('');
  });
});
