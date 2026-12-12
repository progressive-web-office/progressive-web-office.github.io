/**
 * EMBED-013: questions are asked in the page, never with the browser's
 * dialogs (`prompt`, `confirm`, `alert`), which the window of a host
 * application (a Tauri window, for example) may refuse.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
// The parser of the TypeScript 5 compiler (TypeScript 7 has no JavaScript API).
import ts from 'typescript-service';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askChoice, askConfirm, askText, tell } from '../src/app/dialogs';
import { Explorer, MemoryProvider } from '../src/fs';

const BROWSER_DIALOGS = new Set(['prompt', 'confirm', 'alert']);
const GLOBALS = new Set(['window', 'globalThis', 'self', 'top', 'parent']);

/** Every use of the browser's dialogs in a source text: `window.confirm`, `globalThis['alert']`, a bare `prompt(…)`. */
function browserDialogs(source: string, file = 'file.ts'): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  // Names the file declares itself (a parameter or a variable named `confirm` is not the browser's).
  const declared = new Set<string>();
  const found: string[] = [];
  const collect = (node: ts.Node): void => {
    if ((ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isImportSpecifier(node) || ts.isBindingElement(node)) && node.name && ts.isIdentifier(node.name)) declared.add(node.name.text);
    ts.forEachChild(node, collect);
  };
  collect(sf);
  const where = (node: ts.Node): string => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${node.getText()}`;
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && BROWSER_DIALOGS.has(node.name.text) && ts.isIdentifier(node.expression) && GLOBALS.has(node.expression.text)) found.push(where(node));
    else if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && GLOBALS.has(node.expression.text) && ts.isStringLiteralLike(node.argumentExpression) && BROWSER_DIALOGS.has(node.argumentExpression.text)) found.push(where(node));
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && BROWSER_DIALOGS.has(node.expression.text) && !declared.has(node.expression.text)) found.push(where(node));
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(ts|js|mjs)$/.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : [];
  });
}

describe('EMBED-013 no browser dialogs', () => {
  it('finds the uses of the browser dialogs, and only them', () => {
    expect(browserDialogs('if (!window.confirm("x")) return;')).toHaveLength(1);
    expect(browserDialogs('const v = window.prompt("x", "y");')).toHaveLength(1);
    expect(browserDialogs('(notify ?? window.alert)("x");')).toHaveLength(1);
    expect(browserDialogs('globalThis["alert"]("x");')).toHaveLength(1);
    expect(browserDialogs('if (!confirm("x")) return;')).toHaveLength(1);
    expect(browserDialogs('alert("x");')).toHaveLength(1);
    // Not the browser's: a parameter, a method, a string, a comment.
    expect(browserDialogs('function run(confirm: () => boolean) { return confirm(); }')).toEqual([]);
    expect(browserDialogs('this.host.confirm("a", "b"); app.prompt("x");')).toEqual([]);
    expect(browserDialogs('const js = "app.alert(1)"; // window.alert(2)')).toEqual([]);
  });

  it('uses none of them in the sources', () => {
    const root = join(__dirname, '..');
    const found = sources(join(root, 'src')).flatMap((path) => browserDialogs(readFileSync(path, 'utf8'), relative(root, path)));
    expect(found).toEqual([]);
  }, 60_000);
});

const open = (): HTMLDialogElement => {
  const all = document.querySelectorAll<HTMLDialogElement>('dialog.ask-dialog');
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1]!;
};
const escape = (dialog: HTMLDialogElement): void => {
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};
const submit = (dialog: HTMLDialogElement): void => dialog.querySelector('form')!.requestSubmit();
const labelOf = (dialog: HTMLDialogElement): string => document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent!;

afterEach(() => document.body.replaceChildren());

describe('EMBED-013 askText', () => {
  it('asks in a labelled dialog of the page, with the value given, and answers what was typed (Enter)', async () => {
    const answer = askText('Name of the layer', 'Layer 1');
    const dialog = open();
    expect(labelOf(dialog)).toBe('Name of the layer');
    const input = dialog.querySelector('input')!;
    expect(input.value).toBe('Layer 1');
    expect(document.activeElement).toBe(input);
    // The whole value is selected, ready to be replaced.
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 7]);
    // The text field is labelled by the question too.
    expect(input.closest('label')?.textContent).toContain('Name of the layer');
    input.value = 'Sky';
    submit(dialog);
    expect(await answer).toBe('Sky');
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('answers null on Escape and on Cancel, leaving nothing behind', async () => {
    const first = askText('Name?', 'a');
    escape(open());
    expect(await first).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
    const second = askText('Name?', 'a');
    const cancel = [...open().querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!;
    cancel.click();
    expect(await second).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('answers an empty text as the browser did', async () => {
    const answer = askText('Name?');
    const dialog = open();
    expect(dialog.querySelector('input')!.value).toBe('');
    submit(dialog);
    expect(await answer).toBe('');
  });

  it('selects a file name without its extension', async () => {
    const answer = askText('New name:', 'Report.final.odt', { fileName: true });
    const input = open().querySelector('input')!;
    expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe('Report.final');
    submit(open());
    expect(await answer).toBe('Report.final.odt');
    // A name without extension, or a hidden file, is selected whole.
    for (const name of ['README', '.gitignore']) {
      const next = askText('New name:', name, { fileName: true });
      const field = open().querySelector('input')!;
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, name.length]);
      escape(open());
      await next;
    }
  });

  it('keeps the lines of a long question', () => {
    void askText('First line\nSecond line');
    expect(open().querySelector('.ask-message')?.textContent).toBe('First line\nSecond line');
  });
});

describe('EMBED-013 askConfirm', () => {
  it('answers true with OK (focused, so Enter accepts) and false with Cancel or Escape', async () => {
    const yes = askConfirm('Delete the sheet?', 'Delete');
    let dialog = open();
    expect(labelOf(dialog)).toBe('Delete the sheet?');
    const ok = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Delete')!;
    expect(document.activeElement).toBe(ok);
    ok.click();
    expect(await yes).toBe(true);
    expect(document.querySelector('dialog')).toBeNull();

    const no = askConfirm('Delete the sheet?');
    dialog = open();
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(await no).toBe(false);

    const escaped = askConfirm('Delete the sheet?');
    escape(open());
    expect(await escaped).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('labels its answer OK by default', () => {
    void askConfirm('Sure?');
    expect([...open().querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Cancel', 'OK']);
  });
});

describe('EMBED-013 askChoice', () => {
  it('asks to pick one option, the first checked, and answers its index; null on Cancel or Escape', async () => {
    const picked = askChoice('Where should the picture go?', ['Replace the file', 'Save a copy']);
    let dialog = open();
    expect(labelOf(dialog)).toBe('Where should the picture go?');
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.closest('label')?.textContent?.trim())).toEqual(['Replace the file', 'Save a copy']);
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    expect(document.activeElement).toBe(radios[0]);
    radios[1]!.checked = true;
    submit(dialog);
    expect(await picked).toBe(1);
    expect(document.querySelector('dialog')).toBeNull();

    const cancelled = askChoice('Where?', ['A', 'B'], { okLabel: 'Continue' });
    dialog = open();
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Cancel', 'Continue']);
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(await cancelled).toBeNull();
    const escaped = askChoice('Where?', ['A', 'B']);
    escape(open());
    expect(await escaped).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('EMBED-013 tell', () => {
  it('tells in a labelled dialog of the page and resolves once closed', async () => {
    let done = false;
    const told = tell('Nothing to compare.').then(() => (done = true));
    const dialog = open();
    expect(labelOf(dialog)).toBe('Nothing to compare.');
    const buttons = [...dialog.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['OK']);
    expect(document.activeElement).toBe(buttons[0]);
    await Promise.resolve();
    expect(done).toBe(false);
    buttons[0]!.click();
    await told;
    expect(document.querySelector('dialog')).toBeNull();
    const again = tell('Again');
    escape(open());
    await again;
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('stacks a question asked while another is open', async () => {
    const first = askConfirm('First?');
    const second = tell('Second');
    expect(document.querySelectorAll('dialog.ask-dialog')).toHaveLength(2);
    escape(open());
    await second;
    expect(document.querySelectorAll('dialog.ask-dialog')).toHaveLength(1);
    escape(open());
    expect(await first).toBe(false);
  });
});

describe('EMBED-013 the explorer of a host application', () => {
  it('asks in the page when the host gives no dialogs: a file renamed, its name selected without extension, and deleted', async () => {
    const provider = new MemoryProvider('memory', 'Memory', { 'Report.final.md': '# R' });
    const x = new Explorer({ provider, onOpen: () => undefined, strings: { ok: 'Valider', cancel: 'Annuler' } });
    document.body.append(x.element);
    await x.refresh();
    x.element.querySelector<HTMLButtonElement>('[data-path="Report.final.md"]')!.click();
    const renamed = x.renameSelected();
    const input = open().querySelector('input')!;
    expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe('Report.final');
    expect([...open().querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Annuler', 'Valider']);
    input.value = 'Plan.md';
    submit(open());
    await renamed;
    expect((await provider.list('')).map((e) => e.name)).toEqual(['Plan.md']);
    // Cancelled: nothing deleted.
    const kept = x.removeSelected();
    await vi.waitFor(() => open());
    escape(open());
    await kept;
    expect((await provider.list('')).map((e) => e.name)).toEqual(['Plan.md']);
    const removed = x.removeSelected();
    await vi.waitFor(() => open());
    submit(open());
    await removed;
    expect(await provider.list('')).toEqual([]);
  });
});
