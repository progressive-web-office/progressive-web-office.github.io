import { describe, expect, it } from 'vitest';
import { filterCommands, splitShortcut } from '../src/app/palette';

describe('UI-018 command palette', () => {
  const commands = ['Insert table', 'Insert image', 'Table of contents', 'Bold', 'Créer une note', 'Save as format: Word document (.docx)'].map((label) => ({ label }));
  it('finds commands by words in any order, ignoring case and accents', () => {
    expect(filterCommands(commands, 'table').map((c) => c.label)).toEqual(['Table of contents', 'Insert table']);
    expect(filterCommands(commands, 'img ins').map((c) => c.label)).toEqual([]);
    expect(filterCommands(commands, 'image ins').map((c) => c.label)).toEqual(['Insert image']);
    expect(filterCommands(commands, 'creer').map((c) => c.label)).toEqual(['Créer une note']);
    expect(filterCommands(commands, 'docx').map((c) => c.label)).toEqual(['Save as format: Word document (.docx)']);
    expect(filterCommands(commands, '  ')).toHaveLength(6);
  });
});

describe('UI-018 keywords in the command palette', () => {
  it('finds a command by its keywords, in any language', () => {
    const commands = [{ label: 'Review mode', keywords: 'correction relecture proofreading' }, { label: 'Bold' }];
    expect(filterCommands(commands, 'correction').map((c) => c.label)).toEqual(['Review mode']);
    expect(filterCommands(commands, 'mode relec').map((c) => c.label)).toEqual(['Review mode']);
    expect(filterCommands(commands, 'bold').map((c) => c.label)).toEqual(['Bold']);
  });
});

describe('UI-018 shortcuts in the command palette', () => {
  it('finds the keyboard shortcut at the end of a tooltip', () => {
    expect(splitShortcut('Comment (Ctrl+Alt+M)')).toEqual({ label: 'Comment', keys: ['Ctrl+Alt+M'] });
    expect(splitShortcut('Find (Ctrl+F, Ctrl+H)')).toEqual({ label: 'Find', keys: ['Ctrl+F', 'Ctrl+H'] });
    expect(splitShortcut('Next page (k)')).toEqual({ label: 'Next page', keys: ['k'] });
    // UI-025: as shown on Apple platforms.
    expect(splitShortcut('Find (⌘F, ⌘H)')).toEqual({ label: 'Find', keys: ['⌘F', '⌘H'] });
    expect(splitShortcut('Commands (⇧⌘P)')).toEqual({ label: 'Commands', keys: ['⇧⌘P'] });
    expect(splitShortcut('Note (⌥⌘F)')).toEqual({ label: 'Note', keys: ['⌥⌘F'] });
    expect(splitShortcut('Zoom out (-)')).toEqual({ label: 'Zoom out', keys: ['-'] });
    expect(splitShortcut('Previous page (Page Up)')).toEqual({ label: 'Previous page', keys: ['Page Up'] });
    expect(splitShortcut('Full screen (f; Esc to leave)')).toEqual({ label: 'Full screen', keys: ['f'] });
  });

  it('leaves other parentheses alone', () => {
    expect(splitShortcut('Markdown package (.mdz)')).toEqual({ label: 'Markdown package (.mdz)', keys: [] });
    expect(splitShortcut('Sources (BibTeX)')).toEqual({ label: 'Sources (BibTeX)', keys: [] });
    expect(splitShortcut('Save')).toEqual({ label: 'Save', keys: [] });
  });
});

describe('UI-022 commands by category', () => {
  it('finds the commands folded in the menus of a toolbar, with their menu as category', async () => {
    const { collectCommands } = await import('../src/app/palette');
    const { toolGroup } = await import('../src/app/tool-groups');
    const { button, h } = await import('../src/app/dom');
    const bar = h('div', { role: 'toolbar', 'aria-label': 'Formatting' }, button('Bold', () => undefined, { text: 'B' }), toolGroup('Insert', '＋', [button('Table', () => undefined, { text: '▦' })], 'compact'));
    document.body.append(bar);
    // jsdom lays nothing out: every element counts as shown.
    for (const el of bar.querySelectorAll<HTMLElement>('*')) Object.defineProperty(el, 'offsetParent', { get: () => (el.closest('[hidden]') ? null : document.body) });
    const commands = collectCommands(document.body);
    expect(commands.map((c) => [c.category, c.label])).toEqual([
      ['Formatting', 'Bold'],
      ['Insert', 'Table'],
    ]);
    bar.remove();
  });

  it('finds the header actions folded behind "More actions" on a phone (UI-014)', async () => {
    const { collectCommands } = await import('../src/app/palette');
    const { toolGroup } = await import('../src/app/tool-groups');
    const { button, h } = await import('../src/app/dom');
    const more = button('More actions', () => undefined, { text: '⋯', className: 'icon more-toggle' });
    const nav = h('nav', { class: 'header-actions', 'aria-label': 'File actions' }, button('Print', () => undefined), toolGroup('File', '🗂', [button('Pseudonymise…', () => undefined)], 'compact'), more);
    document.body.append(nav);
    // Only the "More actions" button is laid out (when `moreShown`): the other actions are folded behind it.
    const layOut = (moreShown: boolean): void => {
      for (const el of nav.querySelectorAll<HTMLElement>('*')) Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => (moreShown && el.closest('.more-toggle') ? document.body : null) });
    };
    layOut(true);
    expect(collectCommands(document.body).map((c) => c.label)).toEqual(['Print', 'Pseudonymise…', 'More actions']);
    // Nothing in sight, not even "More actions": nothing is offered.
    layOut(false);
    expect(collectCommands(document.body)).toEqual([]);
    nav.remove();
  });

  it('finds a command by its category, and lists them all by category', async () => {
    const { filterCommands, groupByCategory } = await import('../src/app/palette');
    const cmds = [
      { label: 'Send by QR code', category: 'Share', where: 'Header', run: () => undefined },
      { label: 'Table', category: 'Insert', where: 'Formatting', run: () => undefined },
      { label: 'Collaborate', category: 'Share', where: 'Header', run: () => undefined },
    ];
    expect(filterCommands(cmds, 'share').map((c) => c.label)).toEqual(['Collaborate', 'Send by QR code']);
    expect(groupByCategory(cmds).map((c) => c.label)).toEqual(['Collaborate', 'Send by QR code', 'Table']);
  });
});

describe('UI-018 the field of the palette on WebKit (macOS, iOS)', () => {
  const files = ['Claude', 'Claude.ai', 'Claude Code'].map((label, i) => ({ label, where: '', path: ['private'], run: () => void (ran = i) }));
  let ran = -1;
  // jsdom lays nothing out.
  Element.prototype.scrollIntoView ??= () => undefined;
  const open = async () => {
    const { openPalette } = await import('../src/app/palette');
    const done = openPalette(document.body, files, { flat: 10 });
    const input = document.querySelector<HTMLInputElement>('.palette-input')!;
    const active = () => document.querySelector('.palette-list .active .palette-name')?.textContent;
    return { done, input, active };
  };
  const key = (input: HTMLElement, k: string, init: KeyboardEventInit = {}) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

  it('turns off the corrections of the system, whose bubble would take the arrows and Escape', async () => {
    const { input, done } = await open();
    expect(input.getAttribute('autocorrect')).toBe('off');
    expect(input.getAttribute('autocapitalize')).toBe('off');
    expect(input.getAttribute('spellcheck')).toBe('false');
    key(input, 'Escape');
    await done;
  });

  it('moves with the arrows once something is typed, and runs the chosen one with Enter', async () => {
    const { input, active, done } = await open();
    input.value = 'clau';
    input.dispatchEvent(new Event('input'));
    expect(active()).toBe('Claude');
    key(input, 'ArrowDown');
    expect(active()).toBe('Claude.ai');
    key(input, 'Enter');
    await done;
    expect(ran).toBe(1);
  });

  it('closes with Escape even with something typed (a search field would only clear it)', async () => {
    const { input, done } = await open();
    input.value = 'clau';
    input.dispatchEvent(new Event('input'));
    expect(key(input, 'Escape')).toBe(false);
    await done;
    expect(document.querySelector('.palette')).toBeNull();
  });

  it('leaves the keys to a composition under way (an input method choosing its characters)', async () => {
    const { input, active, done } = await open();
    key(input, 'ArrowDown', { isComposing: true });
    expect(active()).toBe('Claude');
    key(input, 'Escape', { isComposing: true });
    expect(document.querySelector('.palette')).not.toBeNull();
    key(input, 'Escape');
    await done;
  });
});

describe('EMBED-009 a host sets how many results the palette shows', () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ label: `Note ${i}`, where: '', category: 'Notes', run: () => undefined }));
  const shownWith = async (opts: import('../src/app/palette').PaletteOptions, typed: string) => {
    Element.prototype.scrollIntoView ??= () => undefined;
    const { openPalette } = await import('../src/app/palette');
    const done = openPalette(document.body, many, opts);
    const input = document.querySelector<HTMLInputElement>('.palette-input')!;
    const count = () => document.querySelectorAll('.palette-list [role=option]').length;
    const before = count();
    input.value = typed;
    input.dispatchEvent(new Event('input'));
    const after = count();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await done;
    return [before, after];
  };

  it('shows no more than the limit, with nothing typed and while typing', async () => {
    expect(await shownWith({ limit: 10 }, 'note')).toEqual([10, 10]);
    expect(await shownWith({ flat: 50, limit: 10 }, 'note')).toEqual([10, 10]);
    expect(await shownWith({ flat: 5, limit: 10 }, 'note')).toEqual([5, 10]);
    // Fewer results than the limit: all of them.
    expect(await shownWith({ limit: 10 }, 'note 42')).toEqual([10, 1]);
  });

  it('shows as many as before without a limit', async () => {
    expect(await shownWith({}, 'note')).toEqual([100, 80]);
    expect(await shownWith({ flat: 50 }, 'note')).toEqual([50, 80]);
  });
});

describe('DRAW-031 the commands of the drawing editor', () => {
  it('reads every key notation of the drawing editor', () => {
    for (const k of ['V', 'Shift+P', 'Ctrl+]', 'Ctrl+[', '/', '+', '−', '0', 'Space']) expect(splitShortcut(`Command (${k})`)).toEqual({ label: 'Command', keys: [k] });
    expect(splitShortcut('Hand: drag to move the view (H, Space)')).toEqual({ label: 'Hand: drag to move the view', keys: ['H', 'Space'] });
  });

  it('lists the rows of tools a sketch keeps behind "More tools" (DRAW-027), not what they hide themselves', async () => {
    const { collectCommands } = await import('../src/app/palette');
    const { button, h } = await import('../src/app/dom');
    const hiddenProps = h('span', { hidden: true }, button('Reference', () => undefined));
    const row = h('div', { role: 'toolbar', 'aria-label': 'Drawing tools', class: 'draw-folded', hidden: true }, button('Rotate clockwise', () => undefined, { text: '⟳', title: 'Rotate clockwise (R)' }), hiddenProps);
    const other = h('div', { role: 'toolbar', 'aria-label': 'Other', hidden: true }, button('Elsewhere', () => undefined));
    document.body.append(row, other);
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => (el.closest('[hidden]') ? null : document.body) });
    expect(collectCommands(document.body).map((c) => [c.label, c.keys])).toEqual([['Rotate clockwise', ['R']]]);
    row.remove();
    other.remove();
  });
});
