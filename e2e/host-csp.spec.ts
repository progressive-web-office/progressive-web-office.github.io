import { expect, test, type Page } from '@playwright/test';

/**
 * EMBED-008: PWO's whole page in the window of a host application, under the
 * policy of that window: no inline script, no eval, no network but the
 * application's own files.
 */
const HOST_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' ipc: http://ipc.localhost; frame-src ardoisix-plugin: http://ardoisix-plugin.localhost; object-src 'none'; base-uri 'none'; form-action 'none'";

/** Opens PWO over a vault of these notes; the list returned grows with what the policy refuses and what fails. */
async function openUnderPolicy(page: Page, notes: Record<string, string>): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': HOST_CSP } });
    },
  );
  await page.addInitScript((initial) => {
    const byId = new Map(Object.entries(initial).map(([path, source], i) => [`n${i}`, { path, source }]));
    const refused = async () => ({ kind: 'refused' });
    const host = {
      list: async () => [...byId].map(([noteId, n]) => ({ noteId, path: n.path })),
      listFolders: async () => [],
      read: async (noteId: string) => ({ kind: 'opened', noteId, ...byId.get(noteId)!, revision: 'r' }),
      statNote: async (noteId: string) => ({ kind: 'stat', noteId, path: byId.get(noteId)!.path, revision: 'r' }),
      write: async ({ noteId, source }: { noteId: string; source: string }) => {
        byId.get(noteId)!.source = source;
        return { kind: 'saved', revision: 'r' };
      },
      createAt: refused,
      createFolder: refused,
      renameFolder: refused,
      deleteFolder: refused,
      renameNote: refused,
      deleteNote: refused,
    };
    Object.assign(window, {
      pwoHost: { label: 'My vault', notes: { ...host, ...(window as unknown as { __models?: object }).__models } },
      __source: (path: string) => [...byId.values()].find((n) => n.path === path)?.source,
    });
  }, notes);
  await page.goto('./');
  return problems;
}

const openNote = (page: Page, name: string): Promise<void> => page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name }).click();

test('opens, edits and saves notes, a base and a canvas under the policy of the window (EMBED-008)', async ({ page }) => {
  const problems = await openUnderPolicy(page, {
    'Home.md': '# Home\n\nSee [[Other]] and $x^2$.\n\n```mermaid\ngraph TD; A-->B\n```\n\n```js\nconst a = 1;\n```\n',
    'Other.md': 'Back to [[Home]].\n',
    'Table.base': 'views:\n  - type: table\n    name: All\n',
    'Board.canvas': '{"nodes":[{"id":"a","type":"text","text":"A card","x":0,"y":0,"width":200,"height":80}],"edges":[]}',
  });
  // The policy applies: the test would prove nothing otherwise.
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__inline = true';
    document.head.append(script);
  });
  expect(await page.evaluate(() => (window as unknown as { __inline?: boolean }).__inline)).toBeUndefined();
  problems.length = 0;

  await openNote(page, 'Other.md');
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Edited.');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(`window.__source('Other.md')`)).toContain('Edited.');
  await openNote(page, 'Home.md');
  await expect(page.locator('.doc-page h1').first()).toHaveText('Home');
  await openNote(page, 'Board.canvas');
  await expect(page.getByText('A card').first()).toBeVisible();
  await openNote(page, 'Table.base');
  await expect(page.locator('.doc-name')).toHaveText('Table.base');
  expect(problems).toEqual([]);
});

test('draws the graph of the notes, its engine read from the application itself (EMBED-008)', async ({ page }) => {
  const problems = await openUnderPolicy(page, { 'Home.md': 'See [[Other]].\n', 'Other.md': 'Back to [[Home]].\n' });
  await openNote(page, 'Home.md');
  await page.getByRole('button', { name: 'Graph of the notes' }).first().click();
  const graph = page.getByRole('dialog', { name: 'Graph of the notes' });
  await expect(graph.locator('canvas, svg').first()).toBeVisible({ timeout: 15_000 });
  await expect(graph.getByText('The graph could not be drawn')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('says that the window does not allow running code, instead of waiting for ever (EMBED-008)', async ({ page }) => {
  await openUnderPolicy(page, { 'Cell.md': '```javascript {run}\nconsole.log(40 + 2)\n```\n' });
  await openNote(page, 'Cell.md');
  await page.getByRole('button', { name: 'Run cell' }).first().click();
  await page.getByRole('dialog', { name: 'Run the code of this document?' }).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByText('The window PWO runs in does not allow running code.')).toBeVisible({ timeout: 15_000 });
});

test('says why the model of the meaning cannot be downloaded in such a window (EMBED-008)', async ({ page }) => {
  await openUnderPolicy(page, { 'Home.md': 'See [[Other]].\n', 'Other.md': 'Back to [[Home]].\n' });
  await openNote(page, 'Home.md');
  await page.getByRole('button', { name: 'Graph of the notes' }).first().click();
  await page.getByRole('dialog', { name: 'Graph of the notes' }).getByRole('button', { name: 'Turn on…' }).click();
  const consent = page.locator('dialog.atlas-consent');
  await consent.getByRole('button', { name: /^Download/ }).click();
  await expect(consent.getByRole('status')).toContainText('could not be reached: the device is offline, or this window does not allow downloads. You can choose the model’s files instead.');
});

test('asks the host for the model of the meaning, and goes to no site (EMBED-014)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__asked = [];
    w.__models = { models: { ensure: async (id: string) => ((w.__asked as string[]).push(id), null), read: async () => new Uint8Array() } };
  });
  const problems = await openUnderPolicy(page, { 'Home.md': 'See [[Other]].\n', 'Other.md': 'Back to [[Home]].\n' });
  await openNote(page, 'Home.md');
  await page.getByRole('button', { name: 'Graph of the notes' }).first().click();
  await page.getByRole('dialog', { name: 'Graph of the notes' }).getByRole('button', { name: 'Turn on…' }).click();
  const consent = page.locator('dialog.atlas-consent');
  await consent.getByRole('button', { name: /^Download/ }).click();
  await expect(consent.getByRole('status')).toContainText('The application did not give the model.');
  expect(await page.evaluate('window.__asked')).toEqual(['granite-r2-q8_0-v1']);
  expect(problems).toEqual([]);
});
