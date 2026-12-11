import { expect, test } from '@playwright/test';

/** The policy of the Ardoisix desktop window: no inline script, no eval, no network but its own. */
const HOST_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

test('a host application imports embed.js and draws Markdown with it, under a strict policy (EMBED-001)', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.route('**/embed-host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': HOST_CSP },
      body: '<!doctype html><meta charset="utf-8"><title>Host</title><main id="out"></main><script type="module" src="./embed-host.js"></script>',
    }),
  );
  await page.route('**/embed-host.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        const pwo = await import('./embed.js');
        const doc = pwo.readMarkdown('# Hello\\n\\nSome *text*.');
        document.getElementById('out').append(pwo.blocksToDom(doc.blocks, document, () => undefined));
        document.body.dataset.exports = Object.keys(pwo).sort().join(',');
        document.body.dataset.api = pwo.EMBED_API;
      `,
    }),
  );
  await page.goto('./embed-host.html');
  await expect(page.locator('#out h1')).toHaveText('Hello');
  await expect(page.locator('#out em')).toHaveText('text');
  await expect(page.locator('body')).toHaveAttribute('data-api', /^\d+\.\d+\.\d+$/);
  const exports = (await page.locator('body').getAttribute('data-exports'))!.split(',');
  expect(exports).toEqual(expect.arrayContaining(['DocumentEditor', 'NoteVault', 'CanvasView', 'CalendarView', 'Decoration']));
  expect(problems).toEqual([]);
});

test('the manifest names files the build serves (EMBED-002)', async ({ request }) => {
  const res = await request.get('./embed-manifest.json');
  expect(res.ok()).toBe(true);
  const manifest = (await res.json()) as { api: string; module: string; styles: string[]; runtime: Record<string, string> };
  expect(manifest.module).toBe('embed.js');
  expect(manifest.styles.length).toBeGreaterThan(0);
  expect(Object.keys(manifest.runtime).sort()).toEqual(['analysisWorker', 'embedWasm', 'embedWorker', 'engineWasm']);
  for (const file of [manifest.module, ...manifest.styles, ...Object.values(manifest.runtime)]) {
    expect((await request.get(`./${file}`)).ok(), file).toBe(true);
  }
});
