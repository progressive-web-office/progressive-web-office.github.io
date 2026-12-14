import { describe, expect, it, vi } from 'vitest';
import { CanvasView, relativePath } from '../src/canvas/view';
import type { ProjectSource, ViewContext } from '../src/app/views';
import { SAMPLE } from './canvas-fixtures';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

function context(project?: ProjectSource): ViewContext & { changed: ReturnType<typeof vi.fn>; openLink: ReturnType<typeof vi.fn> } {
  return {
    changed: vi.fn(),
    statusChanged: () => {},
    choose: async (_t: string, _m: string, options: string[]) => options[0] ?? null,
    openLink: vi.fn(() => true),
    notify: () => {},
    ...(project ? { folderProject: () => project } : {}),
  } as unknown as ViewContext & { changed: ReturnType<typeof vi.fn>; openLink: ReturnType<typeof vi.fn> };
}

const folder = (files: Record<string, string>): ProjectSource => ({
  path: 'Boards/plan.canvas',
  children: async () => [],
  walk: async () => Object.keys(files).map((path) => ({ path })),
  read: async (p) => {
    if (!(p in files)) throw new Error('missing');
    return enc(files[p]!);
  },
});

const open = (text = SAMPLE, project?: ProjectSource) => {
  const ctx = context(project);
  const view = new CanvasView(enc(text), ctx, 'plan.canvas');
  document.body.append(view.element);
  return { view, ctx, el: view.element };
};

describe('CANVAS-001 a canvas shown', () => {
  it('draws the cards (groups behind), the edges with their arrow heads and labels', async () => {
    const { el } = open();
    const nodes = [...el.querySelectorAll<HTMLElement>('.canvas-node')];
    expect(nodes.map((n) => n.dataset.id)).toEqual(['g1', 't1', 'f1', 'l1', 'x1']);
    expect(el.querySelector('.canvas-group-label')!.textContent).toBe('Ideas');
    expect(el.querySelector('.canvas-link-url')!.textContent).toBe('https://example.org');
    expect(el.querySelector('.canvas-unknown-type')!.textContent).toContain('sticker');
    expect(el.querySelectorAll('.canvas-edge')).toHaveLength(2);
    expect(el.querySelectorAll('.canvas-edge polygon')).toHaveLength(2);
    expect(el.querySelector('.canvas-edge-label')!.textContent).toBe('leads to');
    // The colours: a preset on the group, any #RRGGBB on the file card.
    expect(nodes[0]!.style.getPropertyValue('--canvas-colour')).toMatch(/^#/);
    expect(nodes[2]!.style.getPropertyValue('--canvas-colour')).toBe('#123abc');
    await vi.waitFor(() => expect(el.querySelector('.canvas-text .canvas-md h1')?.textContent).toBe('Hello'), { timeout: 5000 });
    expect(el.querySelector('.canvas-text .canvas-md strong')?.textContent).toBe('bold');
  });
  it('shows a note of the folder as its text, a picture as a picture, a missing file as such', async () => {
    const text = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: 'Notes/Plan.md', x: 0, y: 0, width: 200, height: 200 },
        { id: 'b', type: 'file', file: 'pics/a.png', x: 300, y: 0, width: 200, height: 200 },
        { id: 'c', type: 'file', file: 'gone.md', x: 600, y: 0, width: 200, height: 200 },
      ],
      edges: [],
    });
    const { el } = open(text, folder({ 'Notes/Plan.md': '# The plan\n\nGoals.', 'pics/a.png': 'png' }));
    const cards = el.querySelectorAll('.canvas-file');
    await vi.waitFor(() => expect(cards[0]!.querySelector('h1')?.textContent).toBe('The plan'), { timeout: 5000 });
    await flush();
    expect(cards[1]!.querySelector('img')).not.toBeNull();
    expect(cards[2]!.textContent).toContain('gone.md');
  });
  it('says the folder is needed to see the files', () => {
    const { el } = open();
    expect(el.querySelector('.canvas-file')!.textContent).toContain('folder');
  });
  it('shows a canvas that cannot be read, read-only, and saves it unchanged', () => {
    const { view, el } = open('{ broken');
    expect(el.querySelector('.canvas-message')!.textContent).toMatch(/cannot be read/);
    expect(new TextDecoder().decode(view.save())).toBe('{ broken');
    view.addText('x');
    expect(view.canvas.nodes).toHaveLength(0);
  });
});

describe('CANVAS-002 opening files and links', () => {
  it('opens the file of a file card relative to the canvas', async () => {
    const { view, ctx } = open(SAMPLE, folder({ 'Notes/Plan.md': '# Plan' }));
    view.openFile(view.canvas.nodes[2]!);
    await vi.waitFor(() => expect(ctx.openLink).toHaveBeenCalledWith('../Notes/Plan.md'));
  });

  it('finds the file of a card whose path starts at the root of notes kept in a folder (FOLDER-033)', async () => {
    const project = { ...folder({ 'Vault/Notes/Plan.md': '# Plan from the vault', 'Vault/Boards/plan.canvas': '' }), path: 'Vault/Boards/plan.canvas' };
    const { view, ctx, el } = open(SAMPLE, project);
    await vi.waitFor(() => expect(el.textContent).toContain('Plan from the vault'));
    view.openFile(view.canvas.nodes[2]!);
    await vi.waitFor(() => expect(ctx.openLink).toHaveBeenCalledWith('../Notes/Plan.md'));
  });
  it('finds the path of a file seen from a folder', () => {
    expect(relativePath('Boards', 'Notes/Plan.md')).toBe('../Notes/Plan.md');
    expect(relativePath('', 'Notes/Plan.md')).toBe('Notes/Plan.md');
    expect(relativePath('Notes', 'Notes/Plan.md')).toBe('Plan.md');
  });
  it('asks before opening a web address, and refuses other schemes', async () => {
    const { view } = open();
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    // EMBED-013: asked in the page.
    const answer = (button: string): void => {
      const dialog = document.querySelector('dialog.ask-dialog')!;
      expect(dialog.textContent).toContain('https://example.org');
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === button)!.click();
    };
    const refused = view.openUrl('https://example.org');
    answer('Cancel');
    await refused;
    expect(opened).not.toHaveBeenCalled();
    const accepted = view.openUrl('https://example.org');
    answer('OK');
    await accepted;
    expect(opened).toHaveBeenCalledWith('https://example.org', '_blank', 'noopener,noreferrer');
    opened.mockClear();
    await view.openUrl('javascript:alert(1)');
    expect(document.querySelector('dialog.ask-dialog')).toBeNull();
    expect(opened).not.toHaveBeenCalled();
    opened.mockRestore();
  });
});

describe('CANVAS-003 editing', () => {
  it('moves a group with the cards inside it, undoes and redoes', () => {
    const { view, ctx } = open();
    view.moveNodes(['g1'], 100, 50);
    const at = (id: string) => view.canvas.nodes.find((n) => n.id === id)!;
    expect([at('g1').x, at('t1').x, at('f1').y, at('l1').x]).toEqual([60, 100, 50, 0]);
    expect(ctx.changed).toHaveBeenCalled();
    view.undo();
    expect([at('g1').x, at('t1').x]).toEqual([-40, 0]);
    view.redo();
    expect(at('t1').x).toBe(100);
  });
  it('adds cards of every kind, connects them, colours and deletes them', async () => {
    const { view } = open('', folder({ 'Notes/Plan.md': '# x' }));
    const a = view.addText('One');
    const b = view.addText('Two');
    expect(view.canvas.nodes.map((n) => n.text)).toEqual(['One', 'Two']);
    const edge = view.connect(a.id, 'right', b.id, 'left')!;
    expect(view.canvas.edges).toEqual([edge]);
    view.setEdgeLabel(edge.id, 'then');
    expect(view.canvas.edges[0]!.label).toBe('then');
    view.select([a.id]);
    view.setColour('2');
    expect(view.canvas.nodes[0]!.color).toBe('2');
    view.setColour('#00ff00');
    expect(view.canvas.nodes[0]!.color).toBe('#00ff00');
    view.select([]);
    const g = view.addGroup();
    expect(view.canvas.nodes[0]).toBe(g);
    view.setGroupLabel(g.id, 'Steps');
    expect(g.label).toBe('Steps');
    await view.addFile();
    expect(view.canvas.nodes.at(-1)).toMatchObject({ type: 'file', file: 'Notes/Plan.md' });
    // Deleting a card deletes its edges; undo brings both back.
    view.select([a.id]);
    view.deleteSelection();
    expect(view.canvas.nodes.some((n) => n.id === a.id)).toBe(false);
    expect(view.canvas.edges).toHaveLength(0);
    view.undo();
    expect(view.canvas.edges).toHaveLength(1);
  });
  it('edits the text of a card in place', () => {
    const { view, el } = open('');
    const n = view.addText('Old');
    view.editText(n);
    const area = el.querySelector<HTMLTextAreaElement>('.canvas-edit')!;
    area.value = 'New **text**';
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    expect(view.canvas.nodes[0]!.text).toBe('New **text**');
    view.undo();
    expect(view.canvas.nodes[0]!.text).toBe('Old');
  });
  it('deletes with the Delete key and undoes with Ctrl+Z', () => {
    const { view, el } = open();
    view.select(['l1']);
    const scroller = el.querySelector<HTMLElement>('.canvas-scroller')!;
    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(view.canvas.nodes.some((n) => n.id === 'l1')).toBe(false);
    expect(view.canvas.edges.map((e) => e.id)).toEqual(['e1']);
    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    expect(view.canvas.nodes.some((n) => n.id === 'l1')).toBe(true);
  });
  it('changes nothing when read-only', () => {
    const { view } = open();
    view.setReadOnly(true);
    view.moveNodes(['t1'], 10, 10);
    expect(view.canvas.nodes[1]!.x).toBe(0);
  });
});

describe('CANVAS-004 saving', () => {
  it('saves the JSON Canvas with the new cards in the order of the format, unknown fields kept', () => {
    const { view } = open();
    view.addText('Added');
    const back = JSON.parse(new TextDecoder().decode(view.save()));
    const added = back.nodes.at(-1);
    expect(Object.keys(added)).toEqual(['id', 'type', 'text', 'x', 'y', 'width', 'height']);
    expect(back.nodes[0].futureField).toBe(true);
    expect(back.nodes.find((n: { id: string }) => n.id === 'x1').emoji).toBe('*');
    expect(back.meta).toEqual({ version: '1.0' });
  });
});

describe('CANVAS-007 hosted file references', () => {
  it('never obtains the project and edits only the chosen drawing on request', async () => {
    const source = '{ "nodes": [], "edges": [], "extra": 7 }';
    const ctx = { ...context(), folderProject: vi.fn(() => folder({})) };
    const editDrawing = vi.fn();
    const openFile = vi.fn();
    const view = new CanvasView(enc(source), ctx, 'plan.canvas', { editDrawing, openFile });
    const id = view.addFileReference('Ink/Ciel.inkml');
    const card = () => view.element.querySelector<HTMLElement>('.canvas-file')!;
    const action = (label: string) => [...card().querySelectorAll('button')].find(b => b.textContent === label);
    expect(editDrawing).not.toHaveBeenCalled();
    action('Edit drawing')!.click();
    expect(editDrawing).toHaveBeenCalledWith({ nodeId: id, path: 'Ink/Ciel.inkml' });
    await Promise.resolve();
    view.setReadOnly(true);
    expect(action('Edit drawing')).toBeUndefined();
    action('Open file')!.click();
    expect(openFile).toHaveBeenCalledWith({ nodeId: id, path: 'Ink/Ciel.inkml' });
    expect(view.addFileReference('Daily/Monday.md')).toBeNull();
    view.setReadOnly(false);
    view.undo();
    expect(new TextDecoder().decode(view.save())).toBe(source);
    expect(ctx.folderProject).not.toHaveBeenCalled();
  });

  it('rejects invalid paths, stale pickers and additions after disposal', async () => {
    let finish!: (path: string) => void;
    const view = new CanvasView(enc('{}'), context(), 'plan.canvas', { pickFile: () => new Promise(resolve => { finish = resolve; }) });
    for (const path of ['../p.md', '/Users/p.md', 'a//b', 'https://example.org/a']) expect(view.addFileReference(path)).toBeNull();
    const picking = view.addFile();
    view.setReadOnly(true);
    view.setReadOnly(false);
    finish('a.md');
    await picking;
    expect(view.canvas.nodes).toEqual([]);
    view.destroy();
    expect(view.addFileReference('a.md')).toBeNull();
  });
});


it('CANVAS-007 does not dispatch invalid saved references or open concurrent editors for a card', async () => {
  const shape = { type: 'file', x: 0, y: 0, width: 300, height: 200 };
  const ctx = { ...context(), folderProject: vi.fn(() => folder({})) };
  const source = JSON.stringify({ nodes: [
    { ...shape, id: 'outside', file: '../other/drawing.svg' },
    { ...shape, id: 'good', file: 'Ink/Sky.inkml', subpath: '#star' },
    { ...shape, id: 'group', type: 'group', background: 'Sky.png' },
  ], edges: [] });
  let finish!: () => void;
  const editDrawing = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const view = new CanvasView(enc(source), ctx, 'Studio.canvas', { editDrawing });
  expect(view.element.querySelector('[data-id="outside"] button')).toBeNull();
  const action = view.element.querySelector<HTMLButtonElement>('[data-id="good"] .canvas-file-body button')!;
  action.click();
  action.click();
  expect(editDrawing).toHaveBeenCalledTimes(1);
  expect(editDrawing).toHaveBeenCalledWith({ nodeId: 'good', path: 'Ink/Sky.inkml', subpath: '#star' });
  finish();
  await Promise.resolve();
  action.click();
  expect(editDrawing).toHaveBeenCalledTimes(2);
  finish();
  expect(ctx.folderProject).not.toHaveBeenCalled();
  expect(ctx.changed).not.toHaveBeenCalled();
  view.destroy();
});

describe('CANVAS-008 explicit, revocable card previews', () => {
  const shape = { type: 'file', file: 'Daily/Monday.md', x: 0, y: 0, width: 300, height: 200 };
  const make = (host: import('../src/canvas/view').CanvasFileHost, n = 1) => {
    const ctx = { ...context(), folderProject: vi.fn(() => folder({})) };
    const source = JSON.stringify({ nodes: Array.from({ length:n }, (_, i) => ({...shape, id: String(i)})), edges: [] });
    const view = new CanvasView(enc(source), ctx, 'Board.canvas', host);
    const card = (i = 0) => view.element.querySelector<HTMLElement>('[data-id="' + i + '"]')!;
    const toggle = (i = 0) => card(i).querySelector<HTMLButtonElement>('.canvas-preview-toggle')!.click();
    return { view, ctx, card, toggle, source };
  };
  it('only reads on activation and clears a ready preview synchronously when revoked', async () => {
    const readPreview = vi.fn(async () => ({kind:'text' as const, text:'<img src="forbidden">'}));
    const {view,ctx,toggle,card,source} = make({readPreview});
    expect(readPreview).not.toHaveBeenCalled();
    toggle(); await Promise.resolve();
    expect(card().querySelector('pre')?.textContent).toBe('<img src="forbidden">');
    expect(card().querySelector('img')).toBeNull();
    view.revokeFilePreviews();
    expect(view.element.textContent).not.toContain('forbidden');
    expect(card().querySelector('.canvas-preview-toggle')).toBeNull();
    view.render();
    expect(card().querySelector('.canvas-preview-toggle')).toBeNull();
    expect(ctx.folderProject).not.toHaveBeenCalled();
    expect(ctx.changed).not.toHaveBeenCalled();
    expect(new TextDecoder().decode(view.save())).toBe(source);
  });
  it.each(['hide','revoke','replace','destroy'])('ignores a response after %s including an identically named card', async (action) => {
    let finish!: (value: {kind:'text';text:string}) => void;
    let signal!: AbortSignal;
    const {view, toggle, card} = make({readPreview: (_ref, options) => {
      signal = options.signal;
      return new Promise(resolve => {finish = resolve;});
    }});
    const old = card();
    toggle();
    if (action === 'hide') toggle();
    if (action === 'revoke') view.revokeFilePreviews();
    if (action === 'replace') view.render();
    if (action === 'destroy') view.destroy();
    expect(signal.aborted).toBe(true);
    finish({kind:'text',text:'revoked excerpt'});
    await Promise.resolve();
    expect(old.textContent).not.toContain('revoked excerpt');
    expect(view.element.textContent).not.toContain('revoked excerpt');
  });
  it('limits unresolved reads even if a provider ignores cancellation, and refuses oversize text', async () => {
    let finish!: (value:{kind:'text';text:string}) => void;
    const readPreview = vi.fn(() => new Promise<{kind:'text';text:string}>(resolve => {finish = resolve;}));
    const {toggle,view} = make({readPreview}, 5);
    for (let i = 0; i < 4; i++) { toggle(i); toggle(i); }
    toggle(4);
    expect(readPreview).toHaveBeenCalledTimes(4);
    finish({kind:'text',text:'old'});
    await Promise.resolve();
    toggle(4);
    expect(readPreview).toHaveBeenCalledTimes(5);
    finish({kind:'text', text:'Z'.repeat(16385)});
    await Promise.resolve();
    expect(view.element.textContent).not.toContain('ZZZ');
    view.destroy();
  });
});

it('CANVAS-008 an old vault response cannot overwrite a new preview at the same path', async () => {
  const shape = { id:'same', type:'file', file:'Daily/Monday.md', x:0, y:0, width:300, height:200 };
  const board = enc(JSON.stringify({nodes:[shape],edges:[]}));
  let finish!: (value: {kind:'text';text:string}) => void;
  const old = new CanvasView(board, context(), 'Board.canvas', {
    readPreview: () => new Promise(resolve => {finish = resolve;}),
  });
  const click = (v: CanvasView) => v.element.querySelector<HTMLButtonElement>('.canvas-preview-toggle')!.click();
  click(old);
  old.revokeFilePreviews();
  const next = new CanvasView(board, context(), 'Board.canvas', {
    readPreview: async () => ({kind:'text',text:'Current vault'}),
  });
  click(next);
  await Promise.resolve();
  finish({kind:'text',text:'Old vault'});
  await Promise.resolve();
  expect(next.element.querySelector('pre')?.textContent).toBe('Current vault');
  expect(old.element.textContent).not.toContain('Old vault');
  old.destroy();
  next.destroy();
});
