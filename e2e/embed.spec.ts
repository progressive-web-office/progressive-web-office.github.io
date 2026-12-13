import { expect, test, type Page } from '@playwright/test';
import { openApp, openFile } from './helpers';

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

/** A host page under a strict policy that imports embed.js, with the drawing editor opened on a text and its result. */
async function drawHost(page: Page): Promise<{ open(svg: string | null, options: object): Promise<void>; result(): Promise<string> }> {
  await page.route('**/draw-host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': HOST_CSP },
      body: '<!doctype html><meta charset="utf-8"><title>Host</title><main id="out"></main><script type="module" src="./draw-host.js"></script>',
    }),
  );
  // The host links the stylesheets of the manifest, then keeps the module at hand.
  await page.route('**/draw-host.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        const manifest = await (await fetch('./embed-manifest.json')).json();
        for (const href of manifest.styles) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
        window.pwo = await import('./embed.js');
        document.body.dataset.ready = 'yes';
      `,
    }),
  );
  await page.goto('./draw-host.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');
  const open = (svg: string | null, options: object): Promise<void> =>
    page.evaluate(
      ([svg, options]) => {
        const pwo = (window as unknown as { pwo: { editDrawing(host: HTMLElement, svg: string | null, o: object): Promise<string | null> } }).pwo;
        delete document.body.dataset.result;
        void pwo.editDrawing(document.body, svg as string | null, options as object).then((out) => (document.body.dataset.result = out ?? 'null'));
      },
      [svg, options] as const,
    );
  const result = async (): Promise<string> => {
    await expect(page.locator('body')).toHaveAttribute('data-result', /./);
    return (await page.locator('body').getAttribute('data-result'))!;
  };
  return { open, result };
}

test('a host application opens its SVG files in the drawing editor and gets the SVG back (EMBED-022)', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  const { open, result } = await drawHost(page);

  // A new drawing, at once with the freehand tool, on the whole window.
  await open(null, { tool: 'free', full: true, title: 'Sketch' });
  const dialog = page.getByRole('dialog', { name: 'Sketch' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Freehand' })).toHaveAttribute('aria-pressed', 'true');
  const viewport = page.viewportSize()!;
  expect((await dialog.boundingBox())!.width).toBe(viewport.width);
  // A pen stroke, fast: its moves come in one event.
  await page.evaluate(() => {
    const svg = document.querySelector('svg.draw-stage')!;
    const r = svg.getBoundingClientRect();
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
    const at = (x: number, y: number, pressure: number, type: string, init: PointerEventInit = {}): PointerEvent => {
      const event = new PointerEvent(type, { pointerId: 9, pointerType: 'pen', isPrimary: true, bubbles: true, clientX: r.left + (x * r.width) / w, clientY: r.top + (y * r.height) / h, pressure, ...init });
      // Synthetic pointer events do not expose the supplied pen tilt on every engine.
      Object.defineProperties(event, { tiltX: {value: Math.round(x / 10)}, tiltY: {value: -5} });
      return event;
    };
    svg.dispatchEvent(at(40, 40, 0.2, 'pointerdown', { button: 0, buttons: 1 }));
    const moves = [[60, 60, 0.4], [80, 40, 0.7], [100, 60, 1], [120, 40, 0.6], [140, 60, 0.3]].map(([x, y, p]) => at(x!, y!, p!, 'pointermove', { button: -1, buttons: 1 }));
    svg.dispatchEvent(at(140, 60, 0.3, 'pointermove', { button: -1, buttons: 1, coalescedEvents: moves } as PointerEventInit));
    svg.dispatchEvent(at(140, 60, 0, 'pointerup', { button: 0, buttons: 0 }));
  });
  await dialog.getByRole('button', { name: 'Done' }).click();
  const svg = await result();
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  expect(await page.evaluate((s) => (window as unknown as { pwo: { isDrawing(s: string): boolean } }).pwo.isDrawing(s), svg)).toBe(true);
  // The editable drawing, read from the metadata as any XML reader would.
  const meta = await page.evaluate(
    (s) => JSON.parse(new DOMParser().parseFromString(s, 'image/svg+xml').querySelector('metadata')!.textContent!) as { shapes: { kind: string; points: number[][]; pressure?: number[]; time?: number[]; tilt?: number[][] }[] },
    svg,
  );
  expect(meta.shapes).toHaveLength(1);
  expect(meta.shapes[0]!.points).toHaveLength(7);
  expect(meta.shapes[0]!.points.at(-1)).toEqual(meta.shapes[0]!.points.at(-2));
  expect(meta.shapes[0]!.pressure).toEqual([0.2, 0.4, 0.7, 1, 0.6, 0.3, 0]);
  // DRAW-025: the time and the tilt of each point, and the strokes in InkML.
  expect(meta.shapes[0]!.time).toHaveLength(7);
  expect(meta.shapes[0]!.tilt).toEqual([[4, -5], [6, -5], [8, -5], [10, -5], [12, -5], [14, -5], [14, -5]]);
  expect(svg).toContain('<metadata id="pwo-ink"><ink xmlns="http://www.w3.org/2003/InkML">');
  expect(svg).toContain('<channel name="OTx"');
  expect(svg).toContain('stroke="none"');

  // The same file opened again: the same stroke; cancelled: nothing back.
  await open(svg, {});
  const again = page.getByRole('dialog', { name: 'Drawing' });
  await expect(again.locator('.draw-objects button', { hasText: 'Freehand' })).toHaveCount(1);
  await expect(again.locator('.draw-content path[stroke="none"]')).toHaveCount(1);
  await again.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe('null');

  // An SVG made elsewhere: its shapes editable.
  await open('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="50" cy="50" r="20" fill="#ff0000"/></svg>', {});
  await expect(again.locator('.draw-objects button', { hasText: 'Ellipse' })).toHaveCount(1);
  await again.getByRole('button', { name: 'Done' }).click();
  expect(await page.evaluate((s) => (window as unknown as { pwo: { isDrawing(s: string): boolean } }).pwo.isDrawing(s), await result())).toBe(true);

  // DRAW-026: changed by another program since: the page asks which one to edit.
  const status = (svg: string): Promise<string> => page.evaluate((s) => (window as unknown as { pwo: { drawingStatus(s: string): Promise<string> } }).pwo.drawingStatus(s), svg);
  expect(await status(svg)).toBe('drawing');
  const changed = svg.replace('</svg>', '<rect x="150" y="10" width="30" height="20" fill="#00ff00"/></svg>');
  expect(await status(changed)).toBe('changed');
  const question = page.locator('dialog.ask-dialog[open]');
  await open(changed, {});
  await expect(question).toContainText('Another program changed this drawing');
  await question.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe('null');
  await expect(again).toBeHidden();
  // The SVG as it is: the rectangle added elsewhere is there.
  await open(changed, {});
  await question.getByRole('radio', { name: /The SVG as it is now/ }).check();
  await question.getByRole('button', { name: 'Open' }).click();
  await expect(again.locator('.draw-objects button', { hasText: 'Rectangle' })).toHaveCount(1);
  await again.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe('null');
  // The drawing of PWO: as it was saved, the stroke editable.
  await open(changed, {});
  await question.getByRole('radio', { name: /The drawing of PWO/ }).check();
  await question.getByRole('button', { name: 'Open' }).click();
  await expect(again.locator('.draw-objects button', { hasText: 'Freehand' })).toHaveCount(1);
  await expect(again.locator('.draw-objects button', { hasText: 'Rectangle' })).toHaveCount(0);
  await again.getByRole('button', { name: 'Done' }).click();
  expect(await status(await result())).toBe('drawing');

  // InkML: opened as strokes with the freehand tool, given back as InkML while it is only strokes.
  const format = (text: string): Promise<string | null> => page.evaluate((s) => (window as unknown as { pwo: { drawingFormat(s: string): string | null } }).pwo.drawingFormat(s), text);
  const ink = '<ink xmlns="http://www.w3.org/2003/InkML"><traceFormat><channel name="X"/><channel name="Y"/><channel name="F"/></traceFormat><trace>20 20 0.3, 60 40 0.9, 100 20 0.5</trace></ink>';
  expect(await format(ink)).toBe('inkml');
  expect(await format(svg)).toBe('svg');
  expect(await status(ink)).toBe('drawing');
  await open(ink, {});
  await expect(again.locator('.draw-objects button', { hasText: 'Freehand' })).toHaveCount(1);
  // EMBED-026: ink opens with the sketch bar, its pen chosen.
  await expect(again.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await again.getByRole('button', { name: 'Done' }).click();
  const inkBack = await result();
  expect(await format(inkBack)).toBe('inkml');
  expect(inkBack).toContain('<trace');
  // A rectangle added: the standalone SVG comes back.
  await open(ink, { tool: 'rect' });
  const stage = again.locator('svg.draw-stage');
  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + 40, { steps: 3 });
  await page.mouse.up();
  await expect(again.locator('.draw-objects button', { hasText: 'Rectangle' })).toHaveCount(1);
  await again.getByRole('button', { name: 'Done' }).click();
  expect(await format(await result())).toBe('svg');
  expect(problems).toEqual([]);
});

test('a host application shows a sketch of a note as a picture, and keeps its ink compact (EMBED-024)', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  const { open, result } = await drawHost(page);
  const pictureOf = (text: string): Promise<string | null> => page.evaluate((s) => (window as unknown as { pwo: { drawingSvg(s: string): Promise<string | null> } }).pwo.drawingSvg(s), text);
  const ink = '<ink xmlns="http://www.w3.org/2003/InkML"><traceFormat><channel name="X"/><channel name="Y"/><channel name="F"/></traceFormat><trace>20 20 0.3,60 40 0.9,100 20 0.5</trace></ink>';
  // The picture, without the editor, shown by the host as an image from a Blob URL.
  const picture = (await pictureOf(ink))!;
  expect(picture).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  expect(picture).toContain('stroke="none"');
  expect(picture).not.toContain('<metadata');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const size = await page.evaluate(async (svg) => {
    const img = Object.assign(document.createElement('img'), { alt: 'Sketch', src: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) });
    document.getElementById('out')!.append(img);
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, picture);
  expect(size[0]).toBeGreaterThan(0);
  expect(await pictureOf('not a picture')).toBeNull();

  // An empty sketch, drawn with the pen, given back as compact ink.
  await open('<ink xmlns="http://www.w3.org/2003/InkML"/>', { tool: 'free', ink: 'compact' });
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  // EMBED-026: with the sketch bar, its pen chosen.
  await expect(dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    const svg = document.querySelector('svg.draw-stage')!;
    const r = svg.getBoundingClientRect();
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
    const at = (x: number, y: number, pressure: number, type: string, init: PointerEventInit = {}): PointerEvent =>
      new PointerEvent(type, { pointerId: 9, pointerType: 'pen', isPrimary: true, bubbles: true, clientX: r.left + (x * r.width) / w, clientY: r.top + (y * r.height) / h, pressure, tiltX: 10, tiltY: -5, ...init });
    svg.dispatchEvent(at(40, 40, 0.2, 'pointerdown', { button: 0, buttons: 1 }));
    for (const [x, y, p] of [[60, 70, 0.4], [80, 40, 0.7], [100, 70, 1], [120, 40, 0.6]]) svg.dispatchEvent(at(x!, y!, p!, 'pointermove', { button: -1, buttons: 1 }));
    svg.dispatchEvent(at(120, 40, 0, 'pointerup', { button: 0, buttons: 0 }));
  });
  await dialog.getByRole('button', { name: 'Done' }).click();
  const compact = await result();
  expect(compact).toMatch(/^<ink xmlns="http:\/\/www.w3.org\/2003\/InkML">.*<\/ink>$/);
  expect(compact).not.toMatch(/name="(T|OTx|OTy)"|\n/);
  expect(compact).toMatch(/<trace[^>]*>\d+(\.\d)? \d+(\.\d)? 0\.2,/);
  // Its picture, as the editor draws it.
  expect(await pictureOf(compact)).toContain('stroke="none"');
  expect(problems).toEqual([]);
});

test('DRAW-033 an untimed InkML sketch edits by trace order, with keyboard, metadata and cancellation', async ({ page }) => {
  const { open, result } = await drawHost(page);
  const ink =
    '<ink xmlns="http://www.w3.org/2003/InkML"><annotation type="title">Moon</annotation><trace xml:id="moon">10 10, 030.00 30</trace><trace xml:id="sky">50 50, 80 70</trace></ink>';
  await open(ink, {});
  const dialog = page.getByRole('dialog', { name: 'Stroke timeline' });
  await expect(dialog).toContainText('No timestamps');
  const order = dialog.getByLabel('Stroke order');
  await dialog.getByRole('slider', { name: 'Stroke position' }).press('ArrowRight');
  await expect(order).toHaveValue('1');
  await dialog.getByRole('button', { name: 'Move earlier' }).press('Enter');
  await expect(order).toHaveValue('0');
  await dialog.getByLabel('XY coordinates').fill('bad');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('XY coordinates').fill('55 51, 82 73');
  await dialog.getByRole('button', { name: 'Done' }).click();
  const out = await result();
  expect(out).toContain('<annotation type="title">Moon</annotation>');
  expect(out).toMatch(/xml:id="sky">55 51, 82 73<\/trace>.*xml:id="moon">10 10, 030.00 30/);
  await open(ink, {});
  await dialog.locator('circle[data-point="0"]').click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  expect(await result()).toBe(ink);
  await open(ink, {});
  const dot = (await dialog.locator('circle[data-point="0"]').boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(dot.x + 18, dot.y + 8, { steps: 4 });
  await page.mouse.up();
  await expect(dialog.getByLabel('XY coordinates')).not.toHaveValue('10 10, 030.00 30');
  await expect(dialog.getByLabel('XY coordinates')).toHaveValue(/, 030\.00 30$/);
  await dialog.press('Escape');
  expect(await result()).toBe('null');
});

test('DRAW-034 thumbnail selection, zoom and ordinal playback preserve the untimed source', async ({ page }) => {
  const { open, result } = await drawHost(page);
  const ink = '<ink xmlns="http://www.w3.org/2003/InkML"><!-- keep --><annotation type="title">Sky</annotation>' +
    '<trace xml:id="moon">10 10, 30 30</trace><trace xml:id="sky">50 50, 80 70</trace></ink>';
  await open(ink, { timeline: true });
  const dialog = page.getByRole('dialog', { name: 'Stroke timeline' });
  const strip = dialog.getByRole('group', { name: 'Stroke thumbnails' });
  await expect(strip.getByRole('button')).toHaveCount(2, { timeout: 2000 });
  await strip.getByRole('button', { name: '2 · sky' }).press('Enter');
  await expect(dialog.getByLabel('Stroke order')).toHaveValue('1');
  const stage = dialog.getByRole('img');
  const fit = await stage.getAttribute('viewBox');
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await expect(stage).not.toHaveAttribute('viewBox', fit!);
  await page.clock.install();
  await dialog.getByRole('button', { name: 'Play sequence' }).click();
  await expect(stage.locator('polyline:visible')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Pause sequence' }).click();
  await page.clock.fastForward(3000);
  await expect(dialog.getByLabel('Stroke order')).toHaveValue('0');
  await dialog.getByRole('button', { name: 'Play sequence' }).click();
  await page.clock.runFor(2500);
  await expect(dialog.getByLabel('Stroke order')).toHaveValue('1');
  await expect(dialog.getByRole('button', { name: 'Play sequence' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  expect(await result()).toBe(ink);
});


test('CANVAS-007 drop a daily note from the authorised tree and edit a linked drawing explicitly', async ({ page }) => {
  await drawHost(page);
  await page.evaluate(() => {
    const { CanvasView } = (window as unknown as { pwo: typeof import('../src/embed') }).pwo;
    const daily = 'Daily/2026-12-13.md';
    const tree = document.createElement('button');
    tree.textContent = daily;
    tree.draggable = true;
    tree.ondragstart = e => e.dataTransfer!.setData('application/x-demo-note', 'daily');
    const ctx = {
      changed() {}, statusChanged() {},
      folderProject() { document.body.dataset.unexpectedRead = 'yes'; },
    } as unknown as import('../src/app/views').ViewContext;
    const view = new CanvasView(new TextEncoder().encode('{}'), ctx, 'Studio.canvas', {
      pickFile: async () => 'Ink/Sky.inkml',
      editDrawing: ({ path }) => { document.body.dataset.drawing = path; },
    });
    view.element.style.height = '540px';
    document.body.replaceChildren(tree, view.element);
    view.mounted();
    const stage = view.element.querySelector<HTMLElement>('.canvas-scroller')!;
    stage.ondragover = e => e.preventDefault();
    stage.ondrop = e => {
      e.preventDefault();
      if (e.dataTransfer!.getData('application/x-demo-note') !== 'daily') return;
      const id = view.addFileReference(daily, e)!;
      const card = view.element.querySelector<HTMLElement>('[data-id="' + id + '"]')!.getBoundingClientRect();
      document.body.dataset.displacement = String(Math.hypot(card.x + card.width / 2 - e.clientX, card.y + card.height / 2 - e.clientY));
    };
  });
  const button = page.getByRole('button', { name: 'Daily/2026-12-13.md' });
  await page.locator('.canvas-scroller').press('+');
  await button.dragTo(page.locator('.canvas-scroller'), { targetPosition: { x: 290, y: 180 } });
  await expect(page.locator('.canvas-file')).toContainText('Daily/2026-12-13.md');
  expect(Number(await page.locator('body').getAttribute('data-displacement'))).toBeLessThan(3);
  await page.locator('.canvas-toolbar button[data-icon="📄"]').press('Enter');
  await page.getByRole('button', { name: 'Edit drawing' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-drawing', 'Ink/Sky.inkml');
  await expect(page.locator('body')).not.toHaveAttribute('data-unexpected-read', 'yes');
});

test('CANVAS-008 hosts reveal a raster preview explicitly and erase its pixels at lock', async ({page}) => {
  await drawHost(page);
  await page.evaluate(() => {
    const { CanvasView } = (window as unknown as { pwo: typeof import('../src/embed') }).pwo;
    const ctx = {changed() {}, statusChanged() {}} as import('../src/app/views').ViewContext;
    const view = new CanvasView(new TextEncoder().encode('{}'), ctx, 'Studio.canvas', {
      readPreview: async () => {
        document.body.dataset.read = 'yes';
        return {kind:'bitmap',pixels:new ImageData(new Uint8ClampedArray([10,20,30,255]),1,1)};
      },
    });
    view.addFileReference('Ink/Diagram.svg');
    const lock = document.createElement('button');
    lock.textContent = 'Lock demo';
    lock.onclick = () => view.revokeFilePreviews();
    document.body.replaceChildren(view.element,lock);
  });
  const requests:string[] = [];
  page.on('request', r => requests.push(r.url()));
  await expect(page.locator('body')).not.toHaveAttribute('data-read','yes');
  await page.getByRole('button',{name:'Show preview'}).press('Enter');
  const bitmap = await page.locator('.canvas-file canvas').elementHandle();
  expect(await bitmap!.evaluate(el => Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,1,1).data))).toEqual([10,20,30,255]);
  await page.getByRole('button',{name:'Lock demo'}).click();
  await expect(page.locator('.canvas-file canvas')).toHaveCount(0);
  expect(await bitmap!.evaluate(el => (el as HTMLCanvasElement).width)).toBe(0);
  expect(requests).toEqual([]);
});

test('DRAW-035..037 keep a sketch attachment, replay it after reopening, and flatten its editable diagram copy', async ({page}) => {
  const { open, result } = await drawHost(page);
  await open('<ink xmlns="http://www.w3.org/2003/InkML"/>',{tool:'free',sketch:true,ink:'full'});
  const dialog = page.getByRole('dialog',{name:'Drawing'});
  const stage = dialog.locator('svg.draw-stage');
  const gesture = async (x: number, y: number) => {
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + x, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + x + 24, box.y + y + 22,{steps:5});
    await page.mouse.up();
  };
  await gesture(15,18);
  await gesture(40,42);
  await dialog.getByRole('button',{name:'Close, keeping the drawing'}).click();
  const attachment = await result();
  expect(attachment).toContain('<ink ');
  expect(attachment).toContain('name="T"');
  await open(attachment,{sketch:true,ink:'full'});
  await dialog.getByRole('button',{name:'More tools'}).click();
  await dialog.getByRole('button',{name:'Rectangle',exact:true}).click();
  await gesture(52,26);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();
  const mixed = await result();
  const check = await page.evaluate(async ({attachment,mixed}) => {
    const api = (window as unknown as {pwo: typeof import('../src/embed')}).pwo;
    const original = await api.prepareInkReplay(attachment);
    const recorded = await api.prepareInkReplay(mixed);
    const flat = await api.flattenInkTiming(mixed);
    const xml = new DOMParser().parseFromString(flat!,'image/svg+xml');
    const shapes = JSON.parse(xml.querySelector('metadata#pwo-drawing')!.textContent!).shapes as {kind:string}[];
    return {format:api.drawingFormat(mixed),strokes:original?.strokes.length,sameTimes:
      JSON.stringify(recorded?.strokes.map(s=>s.timesMs)) === JSON.stringify(original?.strokes.map(s=>s.timesMs)),
      hasClock: !!flat?.includes('name="T"'), flatReplay:await api.prepareInkReplay(flat!), shapes:shapes.map(s=>s.kind)};
  }, {attachment,mixed});
  expect(check).toEqual({format:'svg',strokes:2,sameTimes:true,hasClock:false,flatReplay:null,shapes:['free','free','rect']});
  await openApp(page);
  await openFile(page,'lesson.svg',mixed,'image/svg+xml');
  await page.getByRole('button',{name:'Flatten timeline'}).click();
  const confirm = page.getByRole('dialog',{name:/irreversible/i});
  const pending = page.waitForEvent('download');
  await confirm.getByRole('button',{name:'Save a copy'}).click();
  expect((await pending).suggestedFilename()).toBe('lesson-flat.svg');
});
