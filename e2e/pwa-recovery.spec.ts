import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const blankShell = '<div id="app"></div>';
const legacyWorker = `
  self.addEventListener('install', event => {
    event.waitUntil(caches.open('legacy-shell').then(cache =>
      cache.put('./index.html', new Response('${blankShell}', { headers: { 'Content-Type': 'text/html' } }))
    ));
  });
  self.addEventListener('activate', event => event.waitUntil(clients.claim()));
  self.addEventListener('fetch', event => {
    if (event.request.mode === 'navigate' && !new URL(event.request.url).pathname.includes('/docs/')) {
      event.respondWith(caches.open('legacy-shell').then(cache => cache.match('./index.html')));
    }
  });`;

const contentTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

test('repairs a broken installed shell, preserves local data and starts offline (PLT-011)', async ({ context, page }) => {
  test.setTimeout(120_000);
  let legacy = true;
  let corrupt = false;
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url!, 'http://localhost').pathname;
    if (!pathname.startsWith('/office/') || pathname.includes('//')) {
      res.writeHead(404).end();
      return;
    }
    const path = pathname.slice('/office/'.length) || 'index.html';
    res.setHeader('content-type', contentTypes[extname(path)] ?? 'application/octet-stream');
    res.setHeader('cache-control', 'no-store');
    if (path === 'sw.js' && legacy) return void res.end(legacyWorker);
    if (path === 'install.html') return void res.end('<title>Install fixture</title>');
    if (corrupt && path.startsWith('assets/i18n-') && path.endsWith('.js')) return void res.end('');
    try {
      res.end(await readFile(resolve('dist', path)));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  try {
    const address = server.address() as { port: number };
    const root = `http://127.0.0.1:${address.port}/office/`;
    await page.goto(root + 'install.html');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>(ok => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
      }
      localStorage.setItem('test.draft', 'draft in another tab');
      await (await caches.open('notebook-example')).put('./attachment', new Response('opaque bytes'));
      await new Promise<void>((ok, fail) => {
        const request = indexedDB.open('notes-example', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('notes');
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('notes', 'readwrite');
          tx.objectStore('notes').put('my note', 'id');
          tx.oncomplete = () => { db.close(); ok(); };
          tx.onerror = () => fail(tx.error);
        };
      });
    });

    const shell = await context.newPage();
    await shell.goto(root);
    await expect(shell.locator('#app')).toBeEmpty();
    legacy = false;
    await page.goto(root + 'docs/recover.html');
    const recover = page.getByRole('button', { name: 'Repair the offline application' });
    const open = page.getByRole('link', { name: 'Open PWO' });
    corrupt = true;
    await recover.click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 60_000 });
    await expect(recover).toBeEnabled();
    await expect(shell.locator('#app')).toBeEmpty();

    corrupt = false;
    await recover.click();
    await expect(open).toBeVisible({ timeout: 60_000 });
    await expect(shell.locator('#app')).toBeEmpty();

    // Damage an entry after a successful upgrade. This time there is no newer worker to install.
    await page.evaluate(async blank => {
      const name = (await caches.keys()).find(key => key.startsWith('pwo-static-precache-'))!;
      const cache = await caches.open(name);
      const entry = (await cache.keys()).find(request => new URL(request.url).pathname.endsWith('/index.html'))!;
      await cache.put(entry, new Response(blank, { headers: { 'Content-Type': 'text/html' } }));
    }, blankShell);
    await shell.reload();
    await expect(shell.locator('#app')).toBeEmpty();
    await page.reload();
    await recover.click();
    await expect(open).toBeVisible({ timeout: 60_000 });
    await open.click();
    await expect(page.getByRole('button', { name: 'New document', exact: true })).toBeVisible();

    await context.setOffline(true);
    await shell.reload();
    await expect(shell.getByRole('button', { name: 'New document', exact: true })).toBeVisible();
    const data = await shell.evaluate(async () => {
      const note = await new Promise<string>((ok, fail) => {
        const request = indexedDB.open('notes-example');
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction('notes').objectStore('notes').get('id');
          read.onerror = () => fail(read.error);
          read.onsuccess = () => { db.close(); ok(read.result); };
        };
      });
      const attachments = await caches.open('notebook-example');
      return [localStorage.getItem('test.draft'), note, await (await attachments.match('./attachment'))?.text()];
    });
    expect(data).toEqual(['draft in another tab', 'my note', 'opaque bytes']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
