import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderEmbed, type EmbedContext } from '../src/document/embeds';
import { attachNotePreview, linkPreviewOn } from '../src/document/note-preview';

const labels = { open: 'Open', missing: (n: string) => `missing ${n}`, loop: 'loop', loading: 'loading' };
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function context(files: Record<string, string>, own?: EmbedContext['own']): EmbedContext & { read: ReturnType<typeof vi.fn> } {
  const read = vi.fn(async () => ({ blocks: [], resources: new Map() }) as never);
  return {
    load: async (target) => (target in files ? { path: `notes/${target}`, bytes: new TextEncoder().encode(files[target]) } : undefined),
    labels,
    open: () => undefined,
    read,
    draw: () => document.createDocumentFragment(),
    own,
  };
}

describe('MD-030 embeds the host draws', () => {
  it('hands the host the file and the part after #, and shows what it draws', async () => {
    const own = vi.fn((_target: string, bytes: Uint8Array, _opts: object) => {
      const el = document.createElement('table');
      el.textContent = new TextDecoder().decode(bytes);
      return el;
    });
    const ctx = context({ 'Books.base': 'views: []' }, own);
    const el = renderEmbed('Books.base#Table', ctx);
    await settle();
    expect(own).toHaveBeenCalledWith('Books.base', expect.anything(), { path: 'notes/Books.base', heading: 'Table', block: undefined, page: undefined });
    expect(el.querySelector('.note-embed-body table')?.textContent).toBe('views: []');
    expect(el.classList.contains('note-embed-host')).toBe(true);
    expect(el.querySelector('.note-embed-open')).not.toBeNull();
    expect(ctx.read).not.toHaveBeenCalled();
  });

  it('shows the embed its own way when the host draws nothing or fails', async () => {
    const ctx = context({ 'Note.md': '# Hi' }, () => undefined);
    const el = renderEmbed('Note', { ...ctx, load: async () => ({ path: 'Note.md', bytes: new TextEncoder().encode('# Hi') }) });
    await settle();
    expect(ctx.read).toHaveBeenCalledWith('# Hi');
    expect(el.classList.contains('note-embed-host')).toBe(false);

    const failing = context({ 'Note.md': '# Hi' }, () => {
      throw new Error('no');
    });
    renderEmbed('Note.md', failing);
    await settle();
    expect(failing.read).toHaveBeenCalledWith('# Hi');
  });

  it('is asked for nested embeds too', async () => {
    const own = vi.fn((target: string) => (target.endsWith('.base') ? document.createElement('span') : undefined));
    const ctx = context({ 'Books.base': 'x' }, own);
    ctx.read.mockResolvedValue({
      blocks: [{ type: 'paragraph', style: 'normal', runs: [{ text: 'Books.base', link: 'wiki:!Books.base' }] }],
      resources: new Map(),
    } as never);
    renderEmbed('Note.md', { ...ctx, load: async (t) => ({ path: t, bytes: new TextEncoder().encode(t === 'Note.md' ? '![[Books.base]]' : 'x') }) });
    await settle();
    await settle();
    expect(own).toHaveBeenCalledWith('Books.base', expect.anything(), expect.anything());
  });
});

describe('DOC-058 the host turns link previews off', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('shows previews only with a folder and unless the host turned them off', () => {
    expect(linkPreviewOn({})).toBe(false);
    expect(linkPreviewOn({ embedFile: async () => undefined })).toBe(true);
    expect(linkPreviewOn({ embedFile: async () => undefined, linkPreview: true })).toBe(true);
    expect(linkPreviewOn({ embedFile: async () => undefined, linkPreview: false })).toBe(false);
  });

  it('does not start a preview while a mouse button is held', () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    root.innerHTML = '<p><a href="wiki:Note">Note</a></p>';
    document.body.append(root);
    const render = vi.fn(() => document.createElement('div'));
    const stop = attachNotePreview(root, { enabled: () => true, render });
    const a = root.querySelector('a')!;
    a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, buttons: 1 }));
    vi.advanceTimersByTime(1000);
    expect(render).not.toHaveBeenCalled();
    a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, buttons: 0 }));
    vi.advanceTimersByTime(1000);
    expect(render).toHaveBeenCalledWith('Note');
    stop();
  });

  it('after a key, hides the preview and starts none until the pointer moves', () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    root.innerHTML = '<p><a href="wiki:Idées">Idées</a> Projet Alpha</p>';
    document.body.append(root);
    const render = vi.fn(() => document.createElement('div'));
    const stop = attachNotePreview(root, { enabled: () => true, render });
    const a = root.querySelector('a')!;
    const at = (x: number): MouseEventInit => ({ bubbles: true, clientX: x, clientY: 10 });
    document.dispatchEvent(new MouseEvent('mousemove', at(5)));
    a.dispatchEvent(new MouseEvent('mouseover', at(5)));
    vi.advanceTimersByTime(1000);
    expect(document.querySelector('.note-preview')).not.toBeNull();
    // Shift alone changes nothing; Shift+ArrowLeft selects: the preview goes.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    expect(document.querySelector('.note-preview')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    expect(document.querySelector('.note-preview')).toBeNull();
    // The text moved under the resting pointer: no new preview.
    a.dispatchEvent(new MouseEvent('mouseout', at(5)));
    document.dispatchEvent(new MouseEvent('mousemove', at(5)));
    a.dispatchEvent(new MouseEvent('mouseover', at(5)));
    vi.advanceTimersByTime(1000);
    expect(render).toHaveBeenCalledTimes(1);
    // The pointer moves: previews are back.
    document.dispatchEvent(new MouseEvent('mousemove', at(6)));
    a.dispatchEvent(new MouseEvent('mouseover', at(6)));
    vi.advanceTimersByTime(1000);
    expect(render).toHaveBeenCalledTimes(2);
    stop();
  });
});
