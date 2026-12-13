import { expect, test, type Page } from '@playwright/test';

/** The policy of the Ardoisix desktop window. */
const HOST_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

/**
 * A host page under a strict policy that imports embed.js, with a fake host:
 * `window.answers` sets what each method answers (`'reject'` rejects it), and
 * `window.calls` records the calls.
 */
async function hostPage(page: Page, problems: string[]): Promise<void> {
  // An unhandled rejection is a page error.
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Unhandled/i.test(m.text())) problems.push(m.text());
  });
  await page.route('**/sync-host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': HOST_CSP },
      body: '<!doctype html><meta charset="utf-8"><title>Host</title><main id="out"></main><script type="module" src="./sync-host.js"></script>',
    }),
  );
  await page.route('**/sync-host.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        const manifest = await (await fetch('./embed-manifest.json')).json();
        for (const href of manifest.styles) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
        const pwo = await import('./embed.js');
        window.pwo = pwo;
        window.calls = [];
        window.config = null;
        window.answers = {};
        const answer = (name, fallback) => {
          const a = window.answers[name];
          if (a === 'reject') return Promise.reject(new Error('host down'));
          return Promise.resolve(a ?? fallback());
        };
        window.host = {
          status: () => { window.calls.push(['status']); return answer('status', () => window.config ? { configured: true, ...window.config } : { configured: false }); },
          save: (c) => { window.calls.push(['save', c]); return answer('save', () => { window.config = { url: c.url, username: c.username }; return { ok: true }; }); },
          forget: () => { window.calls.push(['forget']); return answer('forget', () => { window.config = null; return { ok: true }; }); },
          sync: (label) => { window.calls.push(['sync', label]); return answer('sync', () => ({ ok: true, summary: { uploaded: 0, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: [] } })); },
          update: () => { window.calls.push(['update']); return answer('update', () => ({ ok: true, report: { status: 'upToDate', commit: '0123456789abcdef0123' } })); },
        };
        document.body.dataset.api = pwo.EMBED_API;
        document.body.dataset.ready = 'yes';
      `,
    }),
  );
  await page.goto('./sync-host.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');
}

type Win = { pwo: Record<string, any>; host: object; calls: unknown[][]; answers: Record<string, unknown>; config: unknown; view: { element: HTMLElement; refresh(): Promise<void> } };
const calls = (page: Page): Promise<unknown[][]> => page.evaluate(() => (window as unknown as Win).calls);
const answers = (page: Page, a: Record<string, unknown>): Promise<void> => page.evaluate((a) => void ((window as unknown as Win).answers = a), a);
const mount = (page: Page, view: 'SyncSettingsView' | 'AppUpdateView'): Promise<void> =>
  page.evaluate((view) => {
    const w = window as unknown as Win;
    w.view = new w.pwo[view](w.host);
    document.getElementById('out')!.replaceChildren(w.view.element);
  }, view);

test('a host mounts the sync settings view: address checked, saved, synchronised, forgotten, errors told (EMBED-027)', async ({ page }) => {
  const problems: string[] = [];
  await hostPage(page, problems);
  await expect(page.locator('body')).toHaveAttribute('data-api', '1.12.1');
  await mount(page, 'SyncSettingsView');
  const out = page.locator('#out');
  const state = out.locator('.host-sync-state');
  const result = out.getByRole('status');
  const address = out.getByLabel('Address of the WebDAV collection');
  const user = out.getByLabel('User name');
  const password = out.getByLabel('Password');
  await expect(state).toHaveText('This vault is not synchronised.');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('autocomplete', 'new-password');

  // An http address: refused in the page, the host not called.
  await address.fill('http://dav.example.org/vault');
  await out.getByRole('button', { name: 'Save' }).click();
  await expect(result).toContainText('https://');
  expect((await calls(page)).filter((c) => c[0] === 'save')).toEqual([]);

  // Saved with the trailing slash; the password emptied, the state read again.
  await address.fill('https://dav.example.org/vault');
  await user.fill('ann');
  await password.fill('secret');
  await password.press('Enter');
  await expect(result).toHaveText('Saved.');
  await expect(state).toHaveText('Synchronised with https://dav.example.org/vault/ (ann).');
  await expect(password).toHaveValue('');
  expect((await calls(page)).filter((c) => c[0] === 'save')).toEqual([['save', { url: 'https://dav.example.org/vault/', username: 'ann', password: 'secret' }]]);

  // Synchronised: the summary and the conflicts, the date and time given as label.
  await answers(page, {
    sync: { ok: true, summary: { uploaded: 2, downloaded: 1, deletedLocal: 0, deletedRemote: 1, conflicts: [{ path: 'Notes/a.md', copy: 'Notes/a (conflict 2026-12-13 09:41).md' }, { path: 'b.md' }] } },
  });
  await out.getByRole('button', { name: 'Synchronise now' }).click();
  await expect(result).toHaveText('2 files sent, 1 file received, 1 file deleted on the server, 2 conflicts (both versions kept).');
  await expect(out.locator('.host-sync-conflicts li')).toHaveText(['Notes/a.md → Notes/a (conflict 2026-12-13 09:41).md', 'b.md (remote version restored)']);
  const sync = (await calls(page)).find((c) => c[0] === 'sync')!;
  expect(sync[1]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);

  // An error code, then a host method rejecting.
  await answers(page, { sync: { ok: false, error: 'unauthorized' } });
  await out.getByRole('button', { name: 'Synchronise now' }).click();
  await expect(result).toHaveText('The server refused the user name or the password.');
  await expect(out.locator('.host-sync-conflicts li')).toHaveCount(0);
  await answers(page, { sync: 'reject' });
  await out.getByRole('button', { name: 'Synchronise now' }).click();
  await expect(result).toHaveText('The synchronisation failed.');
  await expect(out.getByRole('button', { name: 'Synchronise now' })).toBeEnabled();

  // Forgotten.
  await answers(page, {});
  await out.getByRole('button', { name: 'Forget' }).click();
  await expect(state).toHaveText('This vault is not synchronised.');
  expect((await calls(page)).some((c) => c[0] === 'forget')).toBe(true);

  // refresh() reads the state again, as when the host's vault changes.
  await page.evaluate(() => void ((window as unknown as Win).config = { url: 'https://other.example/w/', username: 'bob' }));
  await page.evaluate(() => (window as unknown as Win).view.refresh());
  await expect(state).toHaveText('Synchronised with https://other.example/w/ (bob).');
  await expect(result).toHaveText('');

  // In French, an error code translated.
  await page.evaluate(() => (window as unknown as Win).pwo.setLocale('fr'));
  await mount(page, 'SyncSettingsView');
  await answers(page, { sync: { ok: false, error: 'not_found' } });
  await out.getByRole('button', { name: 'Synchroniser maintenant' }).click();
  await expect(result).toHaveText('Aucune collection à cette adresse.');
  expect(problems).toEqual([]);
});

test('a host runs a synchronisation from its palette with syncNow (EMBED-027)', async ({ page }) => {
  const problems: string[] = [];
  await hostPage(page, problems);
  const syncNow = (): Promise<unknown> => page.evaluate(() => (window as unknown as Win).pwo.syncNow((window as unknown as Win).host));
  await answers(page, { sync: { ok: true, summary: { uploaded: 1, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: [{ path: 'a.md', copy: 'a (c).md' }] } } });
  expect(await syncNow()).toEqual({ ok: true, message: '1 file sent, 1 conflict (both versions kept).', lines: ['a.md → a (c).md'] });
  await answers(page, { sync: { ok: false, error: 'not_configured' } });
  expect(await syncNow()).toEqual({ ok: false, message: 'Give the address of the WebDAV collection and the credentials first.', lines: [] });
  await answers(page, { sync: 'reject' });
  expect(await syncNow()).toEqual({ ok: false, message: 'The synchronisation failed.', lines: [] });
  expect(problems).toEqual([]);
});

test('a host mounts the update view and runs updateApp: up to date, installing, an error (EMBED-028)', async ({ page }) => {
  const problems: string[] = [];
  await hostPage(page, problems);
  await mount(page, 'AppUpdateView');
  const out = page.locator('#out');
  const update = out.getByRole('button', { name: 'Update the app' });
  const result = out.getByRole('status');
  await update.click();
  await expect(result).toHaveText('Already up to date (version 0123456789).');
  await answers(page, { update: { ok: true, report: { status: 'installing', commit: 'fedcba98765432100000' } } });
  await update.click();
  await expect(result).toHaveText('New version fedcba9876 downloaded and checked: the installation is starting.');
  await answers(page, { update: { ok: false, error: 'corrupt' } });
  await update.click();
  await expect(result).toHaveText('The downloaded version is corrupt (its SHA-256 fingerprint does not match): nothing was installed.');
  await answers(page, { update: 'reject' });
  await update.click();
  await expect(result).toHaveText('The update failed.');
  await expect(update).toBeEnabled();

  const updateApp = (): Promise<unknown> => page.evaluate(() => (window as unknown as Win).pwo.updateApp((window as unknown as Win).host));
  await answers(page, {});
  expect(await updateApp()).toEqual({ ok: true, message: 'Already up to date (version 0123456789).' });
  await answers(page, { update: { ok: false, error: 'android_only' } });
  expect(await updateApp()).toEqual({ ok: false, message: 'The app updates itself on Android only.' });

  await page.evaluate(() => (window as unknown as Win).pwo.setLocale('fr'));
  await mount(page, 'AppUpdateView');
  await expect(out.getByRole('button', { name: 'Mettre à jour l’app' })).toBeVisible();
  expect(problems).toEqual([]);
});
