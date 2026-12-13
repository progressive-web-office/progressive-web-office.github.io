import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answer, dismiss } from './helpers';

/**
 * A host application's vault (the notebook contract of Ardoisix), in memory; `window.__vault` shows and changes it.
 * With `files` (base64 by path), the host keeps inserted files too (EMBED-016..EMBED-018), reads none of
 * the documents (.docx), and renames them unless `window.__noRename` (EMBED-020); with `window.__graph`,
 * its index gives the graph, with the files when asked (EMBED-019).
 */
async function hostVault(page: Page, notes: Record<string, string>, files?: Record<string, string>): Promise<void> {
  await page.addInitScript(([initial, inserted]) => {
    let seq = 0;
    const rev = () => `r${++seq}`;
    type Note = { path: string; source: string; revision: string };
    const byId = new Map<string, Note>(Object.entries(initial).map(([path, source]) => [`n${++seq}`, { path, source, revision: rev() }]));
    const folders = new Set<string>();
    const vault = {
      folders: () => [...folders],
      mode: 'ok' as 'ok' | 'refuse' | 'fail',
      source: (path: string) => [...byId.values()].find((n) => n.path === path)?.source,
      paths: () => [...byId.values()].map((n) => n.path).sort(),
      add: (path: string, source: string) => void byId.set(`n${++seq}`, { path, source, revision: rev() }),
      editElsewhere: (path: string, source: string) => {
        const n = [...byId.values()].find((x) => x.path === path)!;
        n.source = source;
        n.revision = rev();
      },
    };
    const notes = {
      list: async () => [...byId].map(([noteId, n]) => ({ noteId, path: n.path })),
      listFolders: async () => [...folders],
      read: async (noteId: string) => {
        const n = byId.get(noteId);
        return n ? { kind: 'opened', noteId, ...n } : { kind: 'refused' };
      },
      statNote: async (noteId: string) => {
        const n = byId.get(noteId);
        return n ? { kind: 'stat', noteId, path: n.path, revision: n.revision } : { kind: 'refused' };
      },
      write: async ({ noteId, baseRevision, source }: { noteId: string; baseRevision: string; source: string }) => {
        const n = byId.get(noteId);
        if (!n || vault.mode === 'refuse') return { kind: 'refused' };
        if (vault.mode === 'fail') return { kind: 'failed' };
        if (n.revision !== baseRevision) return { kind: 'conflict' };
        n.source = source;
        n.revision = rev();
        return { kind: 'saved', revision: n.revision };
      },
      createAt: async (path: string) => {
        const noteId = `n${++seq}`;
        byId.set(noteId, { path, source: '', revision: rev() });
        return { kind: 'created', noteId, path, revision: byId.get(noteId)!.revision };
      },
      createFolder: async (path: string) => {
        folders.add(path);
        return { kind: 'created', path };
      },
      renameFolder: async () => ({ kind: 'refused' }),
      deleteFolder: async () => ({ kind: 'refused' }),
      renameNote: async ({ noteId, baseRevision, name }: { noteId: string; baseRevision: string; name: string }) => {
        const n = byId.get(noteId)!;
        if (n.revision !== baseRevision) return { kind: 'conflict' };
        n.path = [...n.path.split('/').slice(0, -1), `${name}.md`].join('/');
        n.revision = rev();
        return { kind: 'renamed', noteId, path: n.path, revision: n.revision };
      },
      index: (window as unknown as { __index?: object }).__index,
      deleteNote: async ({ noteId, baseRevision }: { noteId: string; baseRevision: string }) => {
        if (byId.get(noteId)?.revision !== baseRevision) return { kind: 'conflict' };
        byId.delete(noteId);
        return { kind: 'deleted' };
      },
    };
    if (inserted) {
      // The inserted files; the host's own dialog before a deletion answers `vault.answer`.
      const stored = new Map(Object.entries(inserted).map(([path, b64]) => [path, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
      const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))].map((x) => x.toString(16).padStart(2, '0')).join('');
      Object.assign(vault, {
        answer: 'deleted',
        renameAnswer: '',
        locked: [] as string[],
        graphCalls: [] as string[],
        calls: [] as string[],
        files: () => [...stored.keys()].sort(),
        bytes: (path: string) => (stored.has(path) ? [...stored.get(path)!] : null),
      });
      const v = vault as typeof vault & { answer: string; renameAnswer: string; locked: string[]; graphCalls: string[]; calls: string[] };
      // EMBED-020: renamed or moved, the links of the notes (written from the root) follow, but in the notes locked;
      // EMBED-025: and in those to skip, left as they are.
      const rename = async (from: string, to: string, opts?: { skip?: string[] }) => {
        v.calls.push(`rename ${from} ${to}${opts?.skip ? ` skip ${opts.skip.join(' ')}` : ''}`);
        if (v.renameAnswer) return { kind: v.renameAnswer };
        const bytes = stored.get(from);
        if (!bytes) return { kind: 'missing' };
        if (stored.has(to)) return { kind: 'exists' };
        stored.delete(from);
        stored.set(to, bytes);
        const updated: string[] = [];
        const failed: string[] = [];
        for (const n of byId.values()) {
          if (!n.source.includes(`(${from})`) || opts?.skip?.includes(n.path)) continue;
          if (v.locked.includes(n.path)) {
            failed.push(n.path);
            continue;
          }
          n.source = n.source.split(`(${from})`).join(`(${to})`);
          n.revision = rev();
          updated.push(n.path);
        }
        return { kind: 'renamed', path: to, updated, failed };
      };
      if ((window as unknown as { __graph?: boolean }).__graph)
        Object.assign(notes, {
          index: {
            // EMBED-019: the notes and their wiki links; asked with the files, those the notes use, and one given as written, as an older host does.
            graph: async (opts?: { attachments?: boolean }) => {
              v.graphCalls.push(opts === undefined ? 'none' : JSON.stringify(opts));
              const list = [...byId.values()];
              const nodes: { path: string; kind: string }[] = list.map((n) => ({ path: n.path, kind: 'note' }));
              const edges: [number, number][] = [];
              list.forEach((n, i) => {
                for (const m of n.source.matchAll(/\[\[([^\]|]+)\]\]/g)) {
                  const j = list.findIndex((o) => o.path === `${m[1]}.md`);
                  if (j >= 0) edges.push([i, j]);
                }
              });
              if (opts?.attachments) {
                for (const path of [...stored.keys(), 'as-written.png']) {
                  const users = list.flatMap((n, i) => (n.source.includes(path) || path === 'as-written.png' ? [i] : []));
                  if (!users.length) continue;
                  nodes.push({ path, kind: 'attachment' });
                  for (const i of users) edges.push([i, nodes.length - 1]);
                }
              }
              return { nodes, edges };
            },
          },
        });
      Object.assign(notes, {
        files: {
          list: async () => [...stored.keys()],
          read: async (path: string) => (path.endsWith('.docx') ? null : (stored.get(path) ?? null)),
          ...((window as unknown as { __noRename?: boolean }).__noRename ? {} : { rename }),
          uses: async (path: string) => [...byId.values()].filter((n) => n.source.includes(`(${path})`) || n.source.includes(`[[${path}`)).map((n) => ({ path: n.path, contexts: [] })),
          delete: async (path: string) => {
            v.calls.push(`delete ${path}`);
            if (v.answer !== 'deleted') return { kind: v.answer };
            stored.delete(path);
            return { kind: 'deleted', path };
          },
          write: async (path: string, bytes: Uint8Array, baseSha256?: string) => {
            v.calls.push(`write ${path} ${baseSha256 ? 'over' : 'new'}`);
            const current = stored.get(path);
            if (baseSha256 !== undefined) {
              if (!current || (await sha(current)) !== baseSha256) return { kind: 'conflict' };
            } else if (current) return { kind: 'exists' };
            stored.set(path, new Uint8Array(bytes));
            return { kind: 'saved', path };
          },
        },
      });
    }
    Object.assign(window, { pwoHost: Promise.resolve({ label: 'My vault', notes, ...(window as unknown as { __host?: object }).__host }), __vault: vault });
  }, [notes, files] as const);
  await page.goto('./');
}
const vault = <T>(page: Page, fn: string): Promise<T> => page.evaluate(`window.__vault.${fn}`);

async function openNote(page: Page, name: string): Promise<void> {
  await page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name }).click();
}

test('opens the vault of the host application as the only folder (EMBED-004)', async ({ page }) => {
  await hostVault(page, { 'Home.md': '# Welcome\n', 'Projects/Plan.md': 'The plan.\n' });
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await expect(panel.getByRole('heading', { name: /My vault/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Home.md' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Close the folder' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open a folder' })).toHaveCount(0);
  await openNote(page, 'Home.md');
  await expect(page.locator('.doc-page h1').first()).toHaveText('Welcome');
});

test('saves through the host, and never over a newer revision (EMBED-005)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'First.\n' });
  await openNote(page, 'Home.md');
  const text = page.locator('.ProseMirror').first();
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Mine.');
  await page.keyboard.press('Control+s');
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toContain('First. Mine.');

  // Changed elsewhere: the save is refused, the user keeps their version, then opens the vault's.
  await page.evaluate(() => (window as unknown as { __vault: { editElsewhere(p: string, s: string): void } }).__vault.editElsewhere('Home.md', 'Theirs.\n'));
  await page.keyboard.type(' Again.');
  await page.keyboard.press('Control+s');
  const conflict = page.getByRole('dialog', { name: 'Changed in the vault' });
  await expect(conflict).toBeVisible();
  await conflict.getByRole('button', { name: 'Continue' }).click();
  expect(await vault<string>(page, `source('Home.md')`)).toBe('Theirs.\n');
  await expect(text).toContainText('Again.');
  await page.keyboard.press('Control+s');
  await conflict.getByLabel('Open the vault’s version (mine is lost)').check();
  await conflict.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.ProseMirror').first()).toHaveText('Theirs.');
});

test('keeps the draft when the host refuses or fails, and saves it again on request (EMBED-005)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'First.\n' });
  await openNote(page, 'Home.md');
  const text = page.locator('.ProseMirror').first();
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Mine.');
  await page.evaluate(() => void ((window as unknown as { __vault: { mode: string } }).__vault.mode = 'refuse'));
  await page.keyboard.press('Control+s');
  await expect(page.getByText(/The vault refused to save/)).toBeVisible();
  await page.evaluate(() => void ((window as unknown as { __vault: { mode: string } }).__vault.mode = 'fail'));
  await page.keyboard.press('Control+s');
  const failed = page.getByRole('dialog', { name: 'Not saved' });
  await expect(failed).toBeVisible();
  await page.evaluate(() => void ((window as unknown as { __vault: { mode: string } }).__vault.mode = 'ok'));
  await failed.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toContain('First. Mine.');
});

test('renames the open note through the host: its tab follows (EMBED-006)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'First.\n' });
  await openNote(page, 'Home.md');
  await expect(page.locator('.doc-name')).toHaveText('Home.md');
  // A host's window may have no dialogs of the browser: none is used.
  page.on('dialog', (d) => {
    throw new Error(`a dialog of the browser: ${d.message()}`);
  });
  await page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name: 'Home.md' }).press('F2');
  const name = page.getByRole('dialog', { name: 'Name:' });
  await expect(name.getByRole('textbox')).toHaveValue('Home.md');
  await name.getByRole('textbox').fill('Start.md');
  await name.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => vault<string[]>(page, 'paths()')).toEqual(['Start.md']);
  await expect(page.locator('.doc-name')).toHaveText('Start.md');

  // A new name typed without its extension keeps the note's.
  await page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name: 'Start.md' }).press('F2');
  await name.getByRole('textbox').fill('Rythme');
  await name.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => vault<string[]>(page, 'paths()')).toEqual(['Rythme.md']);
  await expect(page.locator('.doc-name')).toHaveText('Rythme.md');

  // A refused rename says so, as a change of the folder.
  await page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name: 'Rythme.md' }).press('F2');
  await name.getByRole('textbox').fill('Rythme.txt');
  await name.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('alert')).toContainText('The folder could not be changed: A note keeps its kind');
  expect(await vault<string[]>(page, 'paths()')).toEqual(['Rythme.md']);
});

test('makes a folder and deletes a note through the host, asking in the page (EMBED-006)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'First.\n', 'Old.md': 'Gone.\n' });
  page.on('dialog', (d) => {
    throw new Error(`a dialog of the browser: ${d.message()}`);
  });
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'New folder' }).first().click();
  const name = page.getByRole('dialog', { name: 'Name:' });
  await name.getByRole('textbox').fill('Ideas');
  await name.getByRole('textbox').press('Enter');
  await expect.poll(() => vault<string[]>(page, 'folders()')).toEqual(['Ideas']);
  await expect(panel.getByRole('button', { name: 'Ideas' })).toBeVisible();

  await panel.getByRole('button', { name: 'Old.md' }).press('Delete');
  const confirm = page.getByRole('dialog', { name: /Delete .*Old\.md/ });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(await vault<string[]>(page, 'paths()')).toEqual(['Home.md', 'Old.md']);
  await panel.getByRole('button', { name: 'Old.md' }).press('Delete');
  await confirm.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => vault<string[]>(page, 'paths()')).toEqual(['Home.md']);
});

test('gives the host a shell to follow and drive PWO, and shows its start page (EMBED-007)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__events = [];
    w.__ended = 0;
    w.__host = {
      ready: (shell: { on(event: string, f: (d: unknown) => void): void }) => {
        w.__shell = shell;
        for (const name of ['open', 'save', 'rename']) shell.on(name, (d) => (w.__events as unknown[]).push([name, d]));
      },
      startPage: (container: HTMLElement, signal: AbortSignal) => {
        const button = document.createElement('button');
        button.textContent = 'Today';
        button.onclick = () => void (w.__shell as { open(p: string): void }).open('Home.md');
        container.append(button);
        signal.addEventListener('abort', () => void ((w.__ended as number)++));
      },
    };
  });
  await hostVault(page, { 'Home.md': 'First.\n', 'Projects/Plan.md': 'Plan.\n' });
  const shell = <T>(call: string): Promise<T> => page.evaluate(`window.__shell.${call}`);
  // The host's page, not PWO's start screen.
  await expect(page.locator('.host-start').getByRole('button', { name: 'Today' })).toBeVisible();
  await expect(page.locator('section.start')).toHaveCount(0);
  expect(await shell('notes()')).toEqual(['Home.md', 'Projects/Plan.md']);
  expect(await page.evaluate('window.__shell.current()')).toBeUndefined();

  await page.locator('.host-start').getByRole('button', { name: 'Today' }).click();
  await expect(page.locator('.ProseMirror').first()).toHaveText('First.');
  await expect.poll(() => shell('current()')).toBe('Home.md');
  expect(await page.evaluate('window.__ended')).toBe(1);

  const panel = page.getByRole('complementary', { name: 'Folder' });
  await expect(panel.getByRole('button', { name: 'Plan.md' })).toHaveCount(0);
  await shell(`reveal('Projects/Plan.md')`);
  await expect(panel.getByRole('button', { name: 'Plan.md' })).toBeVisible();

  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' More.');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate('window.__events')).toEqual([
    ['open', { path: 'Home.md' }],
    ['save', { path: 'Home.md' }],
  ]);
  await panel.getByRole('button', { name: 'Home.md' }).press('F2');
  await page.getByRole('dialog', { name: 'Name:' }).getByRole('textbox').fill('Start.md');
  await page.getByRole('dialog', { name: 'Name:' }).getByRole('textbox').press('Enter');
  await expect.poll(() => page.evaluate('window.__events.at(-1)')).toEqual(['rename', { from: 'Home.md', to: 'Start.md', kind: 'file' }]);
  expect(await shell('current()')).toBe('Start.md');
  expect(await shell('notes()')).toEqual(['Projects/Plan.md', 'Start.md']);

  // Closed, the host's page comes back.
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(page.locator('.host-start').getByRole('button', { name: 'Today' })).toBeVisible();
});

test('shows what the host changed in its vault, and tells it of a deletion (EMBED-010)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__deleted = [];
    w.__host = {
      ready: (shell: { on(event: string, f: (d: unknown) => void): void }) => {
        w.__shell = shell;
        shell.on('delete', (d) => (w.__deleted as unknown[]).push(d));
      },
    };
  });
  await hostVault(page, { 'Home.md': 'First.\n' });
  await openNote(page, 'Home.md');
  const text = page.locator('.ProseMirror').first();
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Mine.');

  // A note made by the host, linking to the open one; nothing shows until it says so.
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await page.evaluate(`window.__vault.add('Today.md', 'See [[Home]].\\n')`);
  await expect(panel.getByRole('button', { name: 'Today.md' })).toHaveCount(0);
  await page.evaluate('window.__shell.sync()');
  await expect(panel.getByRole('button', { name: 'Today.md' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Linked from \(1\)/ })).toBeVisible();
  // The note being edited is left alone.
  await expect(text).toHaveText('First. Mine.');

  await panel.getByRole('button', { name: 'Today.md' }).first().press('Delete');
  await page.getByRole('dialog', { name: /Delete .*Today\.md/ }).getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => page.evaluate('window.__deleted')).toEqual([{ path: 'Today.md', kind: 'file' }]);
});

test('takes the backlinks, the mentions and the search from the index of the host (EMBED-012)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__asked = [];
    // The notes hold no link: what is shown comes from the host.
    w.__index = {
      backlinks: async (path: string) => ((w.__asked as string[]).push(`backlinks ${path}`), path === 'Home.md' ? [{ path: 'Journal.md', contexts: ['Met at [[Home]].'] }] : []),
      mentions: async () => [{ path: 'Other.md', contexts: ['Home is near.'] }],
      search: async (query: string) => [{ path: 'Other.md', snippets: [`found ${query}`] }],
    };
  });
  await hostVault(page, { 'Home.md': 'First.\n', 'Journal.md': 'Nothing.\n', 'Other.md': 'Nothing either.\n' });
  await openNote(page, 'Home.md');
  await expect(page.getByRole('button', { name: /Linked from \(1\)/ })).toBeVisible();
  await expect(page.locator('.folder-backlinks').getByText('Met at [[Home]].')).toBeVisible();

  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('searchbox', { name: 'Search the folder' }).fill('anything');
  await expect(panel.getByText('found anything')).toBeVisible();
});

const PNG = readFileSync('tests/fixtures/images/plain.png').toString('base64');
/** The width and height written in a PNG's header. */
const pngSize = (bytes: number[] | null): [number, number] | null => {
  if (!bytes) return null;
  const b = Buffer.from(bytes);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

test('lists the inserted files beside the notes, shows the pictures of the notes, and deletes a file through the host only (EMBED-016, EMBED-017, IMG-010)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'Look: ![A photo](photo.png) and ![Other](old.png)\n', 'Other.md': 'Also ![](photo.png)\n' }, { 'photo.png': PNG, 'old.png': PNG, 'spare.png': PNG });
  page.on('dialog', (d) => {
    throw new Error(`a dialog of the browser: ${d.message()}`);
  });
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await expect(panel.getByRole('button', { name: 'photo.png' })).toBeVisible();
  await openNote(page, 'Home.md');
  const doc = page.getByRole('textbox', { name: 'Document' });
  const img = doc.getByRole('img', { name: 'A photo' });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(32);

  // Said no in the host's dialog: nothing changes, and PWO asked nothing.
  await page.evaluate(() => void ((window as unknown as { __vault: { answer: string } }).__vault.answer = 'cancelled'));
  await img.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Remove from the note' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Delete the file…' }).click();
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['delete photo.png']);
  await expect(page.locator('dialog.ask-dialog')).toHaveCount(0);
  await expect(img).toHaveCount(1);
  // Refused: told in the page.
  await page.evaluate(() => void ((window as unknown as { __vault: { answer: string } }).__vault.answer = 'refused'));
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Delete the file…' }).click();
  await expect(page.getByText(/refused to delete “photo\.png”/)).toBeVisible();
  await expect(img).toHaveCount(1);
  // Deleted: the picture leaves the note, the file the explorer.
  await page.evaluate(() => void ((window as unknown as { __vault: { answer: string } }).__vault.answer = 'deleted'));
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Delete the file…' }).click();
  await expect(img).toHaveCount(0);
  expect(await vault<string[]>(page, 'files()')).toEqual(['old.png', 'spare.png']);
  await expect(panel.getByRole('button', { name: 'photo.png' })).toHaveCount(0);

  // IMG-010: removed from the note, the file kept.
  await doc.getByRole('img', { name: 'Other' }).click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Remove from the note' }).click();
  await expect(doc.getByRole('img', { name: 'Other' })).toHaveCount(0);
  expect(await vault<string[]>(page, 'files()')).toEqual(['old.png', 'spare.png']);

  await page.keyboard.press('Control+s');
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).not.toMatch(/photo\.png|old\.png/);

  // From the explorer: the host asks, PWO does not.
  await panel.getByRole('button', { name: 'spare.png' }).press('Delete');
  await expect.poll(() => vault<string[]>(page, 'files()')).toEqual(['old.png']);
  await expect(page.locator('dialog.ask-dialog')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'spare.png' })).toHaveCount(0);
  // Opened from the explorer, as any picture of a folder.
  await panel.getByRole('button', { name: 'old.png' }).click();
  await expect.poll(() => page.locator('.picture-view img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(32);
});

test('an edited picture of the vault replaces its file, or is saved as a copy next to the note, as the user chooses (EMBED-018)', async ({ page }) => {
  await hostVault(page, { 'Home.md': '![A photo](photo.png)\n', 'Other.md': 'Also ![](photo.png)\n' }, { 'photo.png': PNG });
  await openNote(page, 'Home.md');
  const img = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'A photo' });
  const natural = () => img.evaluate((el: HTMLImageElement) => (el.complete ? [el.naturalWidth, el.naturalHeight] : [0, 0]));
  await expect.poll(natural).toEqual([32, 16]);
  const turn = async (): Promise<void> => {
    await img.click({ button: 'right' });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Edit the picture…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit the picture' });
    await dialog.getByRole('button', { name: 'Turn right' }).click();
    // The turned picture changes the dialog's layout: Apply once it has settled.
    await expect(dialog.getByRole('status')).toHaveText('16 × 32 px');
    await expect(dialog.locator('canvas')).toHaveJSProperty('width', 16);
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toHaveCount(0);
  };

  // Cancelled: the previous picture stays, the file too.
  await turn();
  const choice = page.getByRole('dialog', { name: /“photo\.png”/ });
  await expect(choice.getByLabel('Replace the file (used by 2 notes)')).toBeChecked();
  await expect(choice.getByLabel('Save a copy next to the note')).toBeVisible();
  await dismiss(page);
  await expect.poll(natural).toEqual([32, 16]);
  expect(pngSize(await vault<number[]>(page, `bytes('photo.png')`))).toEqual([32, 16]);

  // Replaced: over the bytes read, the link kept.
  await turn();
  await answer(page);
  await expect.poll(natural).toEqual([16, 32]);
  expect(await vault<string[]>(page, 'calls')).toEqual(['write photo.png over']);
  expect(pngSize(await vault<number[]>(page, `bytes('photo.png')`))).toEqual([16, 32]);

  // A copy next to the note: only this note links to it.
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Paint on the picture' }).click();
  const painting = page.getByRole('dialog', { name: 'Painting' });
  const box = (await painting.locator('canvas.paint-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 4 });
  await page.mouse.up();
  await painting.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('dialog', { name: /“photo\.png”/ }).getByLabel('Save a copy next to the note').check();
  await answer(page);
  await expect.poll(() => vault<string[]>(page, 'files()')).toEqual(['photo (2).png', 'photo.png']);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('Control+s');
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toBe('![A photo](photo%20(2).png)\n');
  expect(await vault<string>(page, `source('Other.md')`)).toBe('Also ![](photo.png)\n');
});

test('a new drawing of a note of the vault is a new file of the host, next to the note; redrawn, it replaces the file (EMBED-023, EMBED-018)', async ({ page }) => {
  await hostVault(page, { 'Home.md': '# Home\n' }, { 'photo.png': PNG });
  await openNote(page, 'Home.md');
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Drawing or schematic…' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const box = (await dialog.locator('svg.draw-stage').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 4 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done' }).click();
  // Written by the host as a new file (no base), next to the note.
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['write drawing.svg new']);
  expect(new TextDecoder().decode(new Uint8Array(await vault<number[]>(page, `bytes('drawing.svg')`)))).toContain('<metadata id="pwo-drawing">');
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('Control+s');
  // Linked, not held: no data: address in the note.
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toContain('![](drawing.svg)');
  expect(await vault<string>(page, `source('Home.md')`)).not.toContain('data:');

  // Redrawn: replaced over the bytes read.
  // (Without a description, the picture is not an img for the accessibility tree.)
  const img = page.locator('.ProseMirror img').first();
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Edit the drawing' }).click();
  await dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Ellipse', exact: true }).click();
  await page.mouse.move(box.x + 150, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 90, { steps: 4 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog', { name: /“drawing\.svg”/ })).toBeVisible();
  await answer(page);
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['write drawing.svg new', 'write drawing.svg over']);
  expect(new TextDecoder().decode(new Uint8Array(await vault<number[]>(page, `bytes('drawing.svg')`)))).toContain('ellipse');
});

const natural = (page: Page, name: string) => () =>
  page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name }).evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0));

test('renames and moves an inserted file through the host: the links of the notes follow, and the open note is read again (EMBED-020)', async ({ page }) => {
  await hostVault(page, { 'Home.md': '![A photo](photo.png)\n', 'Other.md': 'Also ![](photo.png)\n', 'Locked.md': 'Mine ![](photo.png)\n' }, { 'photo.png': PNG });
  page.on('dialog', (d) => {
    throw new Error(`a dialog of the browser: ${d.message()}`);
  });
  await page.evaluate(() => void ((window as unknown as { __vault: { locked: string[] } }).__vault.locked = ['Locked.md']));
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await openNote(page, 'Home.md');
  await expect.poll(natural(page, 'A photo')).toBe(32);

  // F2: a new name typed without its extension keeps it; the host renames, the links follow.
  await panel.getByRole('button', { name: 'photo.png' }).press('F2');
  await answer(page, 'holiday');
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['rename photo.png holiday.png']);
  await expect(panel.getByRole('button', { name: 'holiday.png' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'photo.png' })).toHaveCount(0);
  expect(await vault<string>(page, `source('Other.md')`)).toBe('Also ![](holiday.png)\n');
  // The notes whose links could not follow are named in the page.
  await expect(page.getByRole('alert')).toContainText('The links of these notes could not follow the file: Locked.md.');
  // The open note had no unsaved changes: read again, its picture is the renamed file, and it saves over the host's revision.
  await expect.poll(natural(page, 'A photo')).toBe(32);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Nice.');
  await page.keyboard.press('Control+s');
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toMatch(/^!\[A photo\]\(holiday\.png\).*Nice\./);

  // Unsaved changes are kept when the host changes the note's links: the user is told.
  await page.keyboard.type(' More.');
  await panel.getByRole('button', { name: 'New folder' }).first().click();
  await answer(page, 'pics');
  await expect(panel.getByRole('button', { name: 'pics' })).toBeVisible();
  // Dragged onto the folder (the events of a drag and drop, with what they carry).
  const carried = await page.evaluateHandle(() => new DataTransfer());
  await panel.getByRole('button', { name: 'holiday.png' }).dispatchEvent('dragstart', { dataTransfer: carried });
  await panel.getByRole('button', { name: 'pics' }).dispatchEvent('dragover', { dataTransfer: carried });
  await panel.getByRole('button', { name: 'pics' }).dispatchEvent('drop', { dataTransfer: carried });
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['rename photo.png holiday.png', 'rename holiday.png pics/holiday.png']);
  await expect(page.getByRole('alert')).toContainText('The vault changed the links of “Home.md” to follow the file');
  await expect(page.locator('.ProseMirror').first()).toContainText('Nice. More.');
  expect(await vault<string>(page, `source('Home.md')`)).toContain('(pics/holiday.png)');
  expect(await vault<string[]>(page, 'files()')).toEqual(['pics/holiday.png']);

  // An answer other than renamed is told clearly.
  await page.evaluate(() => void ((window as unknown as { __vault: { renameAnswer: string } }).__vault.renameAnswer = 'invalid'));
  await panel.getByRole('button', { name: 'holiday.png' }).press('F2');
  await answer(page, 'x');
  await expect(page.getByRole('alert')).toContainText('“x.png” is not a valid name or place for this file in the vault.');
  expect(await vault<string[]>(page, 'files()')).toEqual(['pics/holiday.png']);
});

test('renames or moves the file of a picture from its menu: the other notes follow through the host, the open note keeps its changes (EMBED-025)', async ({ page }) => {
  await hostVault(page, { 'Home.md': 'Draft ![A photo](photo.png) and ![](photo.png)\n', 'Other.md': 'Also ![](photo.png)\n' }, { 'photo.png': PNG });
  page.on('dialog', (d) => {
    throw new Error(`a dialog of the browser: ${d.message()}`);
  });
  await openNote(page, 'Home.md');
  await expect.poll(natural(page, 'A photo')).toBe(32);
  // An unsaved change of the note, kept through the renaming.
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Mine.');
  const picture = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'A photo' });
  const rename = async (): Promise<void> => {
    await picture.click({ button: 'right' });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Rename or move the file…' }).click();
  };

  // Cancelled: nothing changes.
  await rename();
  const question = page.locator('dialog.ask-dialog[open]');
  await expect(question.getByRole('textbox')).toHaveValue('photo.png');
  await dismiss(page);
  expect(await vault<string[]>(page, 'calls')).toEqual([]);
  expect(await vault<string[]>(page, 'files()')).toEqual(['photo.png']);

  // The name typed without its extension, in another folder: the host moves it, the other note follows.
  await rename();
  await answer(page, 'pics/holiday');
  await expect.poll(() => vault<string[]>(page, 'calls')).toEqual(['rename photo.png pics/holiday.png skip Home.md']);
  expect(await vault<string[]>(page, 'files()')).toEqual(['pics/holiday.png']);
  expect(await vault<string>(page, `source('Other.md')`)).toBe('Also ![](pics/holiday.png)\n');
  // The open note was not read again: its changes are there, both its pictures point to the new link, unsaved.
  expect(await vault<string>(page, `source('Home.md')`)).toBe('Draft ![A photo](photo.png) and ![](photo.png)\n');
  await expect(page.locator('.ProseMirror').first()).toContainText('Mine.');
  await expect(page.locator('.modified')).toBeVisible();
  await expect.poll(natural(page, 'A photo')).toBe(32);
  await page.keyboard.press('Control+s');
  await expect.poll(() => vault<string>(page, `source('Home.md')`)).toBe('Draft ![A photo](pics/holiday.png) and ![](pics/holiday.png) Mine.\n');

  // A name taken is told in the page, and nothing changes.
  await page.evaluate(() => void ((window as unknown as { __vault: { renameAnswer: string } }).__vault.renameAnswer = 'exists'));
  await rename();
  await expect(question.getByRole('textbox')).toHaveValue('pics/holiday.png');
  await answer(page, 'beach');
  await expect(page.getByText('“beach.png” already exists in the vault.')).toBeVisible();
  expect(await vault<string[]>(page, 'files()')).toEqual(['pics/holiday.png']);
  await expect(page.locator('.modified')).toHaveCount(0);
});

test('without the host renaming its files, renaming one is refused; a document of the vault says it cannot be read (EMBED-020)', async ({ page }) => {
  await page.addInitScript(() => void ((window as unknown as { __noRename: boolean }).__noRename = true));
  await hostVault(page, { 'Home.md': '# Home\n' }, { 'photo.png': PNG, 'report.docx': PNG });
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'photo.png' }).press('F2');
  await answer(page, 'holiday');
  await expect(page.getByRole('alert')).toContainText('The vault renames notes and folders only');
  expect(await vault<string[]>(page, 'files()')).toEqual(['photo.png', 'report.docx']);

  // Listed, but not given to read: said so in the page, in the language of the interface.
  await panel.getByRole('button', { name: 'report.docx' }).click();
  await expect(page.getByRole('alert')).toContainText('“report.docx” cannot be read from the vault');
});

test('on request, the graph of the vault shows its inserted files from the index of the host, and opens them (EMBED-019)', async ({ page }) => {
  await page.addInitScript(() => void ((window as unknown as { __graph: boolean }).__graph = true));
  await hostVault(page, { 'Home.md': '![A photo](assets/photo.png) [[Other]]\n', 'Other.md': 'Also ![](assets/photo.png)\n' }, { 'assets/photo.png': PNG, 'spare.png': PNG });
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  const graph = page.getByRole('dialog', { name: 'Graph of the notes' });
  const status = graph.getByRole('status').first();
  const table = graph.getByRole('table', { name: 'Links between the notes' });
  await expect(status).toHaveText('Notes: 2 · links: 1 · links to notes not written yet: 0', { timeout: 30_000 });
  // Off: the graph is asked as before, with no option.
  expect(new Set(await vault<string[]>(page, 'graphCalls'))).toEqual(new Set(['none']));

  await graph.getByLabel('Inserted files').check();
  await expect(status).toHaveText('Notes: 3 · links: 3 · links to notes not written yet: 0', { timeout: 30_000 });
  expect(await vault<string[]>(page, 'graphCalls')).toContain('{"attachments":true}');
  // The file the vault holds, marked as a file; one given as written, which it does not hold, is left out.
  await expect(table.getByRole('rowheader')).toHaveText(['Home', 'Other', 'photo.png']);
  const photo = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'photo.png' }) });
  await expect(photo).toContainText('File');
  await photo.getByRole('rowheader').getByRole('button').click();
  await expect(graph).toBeHidden();
  await expect.poll(() => page.locator('.picture-view img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(32);
});
