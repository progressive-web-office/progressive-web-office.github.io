import { expect, test, type Locator, type Page } from '@playwright/test';
import { answer, dismiss, openApp, openFile } from './helpers';

/** Three strokes: A (four points) and B (two) at the top left, C far at the bottom right; the drawing is 620 × 400. */
const INK = `<?xml version="1.0" encoding="UTF-8"?>
<ink xmlns="http://www.w3.org/2003/InkML">
  <traceFormat>
    <channel name="X" type="decimal"/>
    <channel name="Y" type="decimal"/>
    <channel name="F" type="decimal" min="0" max="1"/>
  </traceFormat>
  <trace>40 40 0.5, 80 60 0.5, 120 40 0.5, 160 60 0.5</trace>
  <trace>40 200 0.5, 300 220 0.5</trace>
  <trace>560 360 0.5, 600 380 0.5</trace>
</ink>`;

/** A point of the drawing, and the pressure of the pen there. */
type Reading = [number, number, number?];

/** A stroke made of pointer events, as a pen, a finger or a mouse gives them. */
async function stroke(page: Page, pointerType: 'pen' | 'touch' | 'mouse', readings: Reading[]): Promise<void> {
  // The editor may still be opening (the drawing reopened): its stage first.
  await page.locator('svg.draw-stage').waitFor();
  await page.evaluate(
    ({ pointerType, readings }) => {
      const svg = document.querySelector('svg.draw-stage')!;
      const r = svg.getBoundingClientRect();
      const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
      const screen = readings.map(([x, y, p]) => ({ clientX: r.left + (x * r.width) / w, clientY: r.top + (y * r.height) / h, pressure: p ?? 0.5 }));
      const base = { pointerId: pointerType === 'pen' ? 7 : pointerType === 'touch' ? 3 : 1, pointerType, isPrimary: true, bubbles: true, cancelable: true, composed: true };
      const ev = (type: string, at: (typeof screen)[number], init: PointerEventInit = {}): PointerEvent => new PointerEvent(type, { ...base, ...at, ...init });
      const first = screen[0]!;
      const down = document.elementFromPoint(first.clientX, first.clientY) ?? svg;
      down.dispatchEvent(ev('pointerdown', first, { button: 0, buttons: 1 }));
      for (const at of screen.slice(1)) down.dispatchEvent(ev('pointermove', at, { button: -1, buttons: 1 }));
      down.dispatchEvent(ev('pointerup', screen[screen.length - 1]!, { button: 0, buttons: 0, pressure: 0 }));
    },
    { pointerType, readings },
  );
}

/** The editor opened on the ink file by PWO itself. */
async function openInk(page: Page): Promise<Locator> {
  await openFile(page, 'sketch.inkml', INK, 'application/inkml+xml');
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await expect(dialog.locator('.draw-objects button', { hasText: 'Freehand' })).toHaveCount(3);
  return dialog;
}

const bar = (dialog: Locator): Locator => dialog.getByRole('toolbar', { name: 'Sketch tools' });
const tool = (dialog: Locator, name: string): Locator => bar(dialog).getByRole('button', { name, exact: true });
/** The rendered element of the n-th shape of the list of objects. */
const shape = async (dialog: Locator, n: number): Promise<Locator> => {
  const id = await dialog.locator('.draw-objects button').nth(n).getAttribute('data-id');
  return dialog.locator(`.draw-content [data-id="${id}"]`);
};

test('an ink file opens with the sketch bar: named icon buttons, large enough to touch, wrapping on a narrow window (DRAW-027, EMBED-026)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openInk(page);
  const sketch = bar(dialog);
  await expect(sketch).toBeVisible();
  // In place of the toolbar and the properties.
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeHidden();
  await expect(dialog.getByRole('group', { name: 'Properties' })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Download the ink (InkML)' })).toBeHidden();
  // In order: tools, colours, widths, pressure, history, zoom, clear, more tools, done.
  const apple = await page.evaluate(() => /Mac|iP(hone|ad|od)/.test(navigator.platform));
  const names = await sketch.getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  expect(names).toEqual([
    'Pen', 'Eraser', 'Lasso', 'Hand',
    'White', 'Light grey', 'Yellow', 'Red', 'Green', 'Blue', 'Purple', 'Black', 'Other colour',
    'Thickness 2', 'Thickness 4', 'Thickness 8', 'Thickness 16',
    'Pressure', apple ? 'Undo (⌘Z)' : 'Undo (Ctrl+Z)', apple ? 'Redo (⌘Y)' : 'Redo (Ctrl+Y)', 'Zoom in', 'Zoom out', 'Fit to the view', 'Recentre', 'Clear', 'More tools', 'Close, keeping the drawing',
  ]);
  for (const b of await sketch.getByRole('button').all()) {
    expect(await b.getAttribute('title')).toBeTruthy();
    const box = (await b.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // The pen is chosen, the black ringed.
  await expect(tool(dialog, 'Pen')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(dialog, 'Hand')).toHaveAttribute('aria-pressed', 'false');
  await expect(tool(dialog, 'Black')).toHaveAttribute('aria-pressed', 'true');

  // A narrow window: the bar wraps, nothing out of the window.
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(async () => (await sketch.boundingBox())!.height).toBeGreaterThan(44 * 3);
  for (const b of await sketch.getByRole('button').all()) {
    const box = (await b.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  expect(errors).toEqual([]);
});

test('a drawing opens without the sketch bar (DRAW-027)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New drawing or schematic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await expect(bar(dialog)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a colour and a width go to new strokes and to the selection in one step; Clear is undone; More tools shows every row (DRAW-027)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openInk(page);
  const objects = dialog.locator('.draw-objects button');
  // New strokes: red, 8 wide.
  await tool(dialog, 'Red').click();
  await tool(dialog, 'Thickness 8').click();
  await expect(tool(dialog, 'Red')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(dialog, 'Black')).toHaveAttribute('aria-pressed', 'false');
  await expect(tool(dialog, 'Thickness 8')).toHaveAttribute('aria-pressed', 'true');
  await stroke(page, 'mouse', [[300, 60], [340, 90], [380, 60], [420, 90]]);
  await expect(objects).toHaveCount(4);
  const drawn = await shape(dialog, 3);
  await expect(drawn).toHaveAttribute('stroke', '#e53935');
  await expect(drawn).toHaveAttribute('stroke-width', '8');
  // The stroke just drawn is not selected: the next colour does not change it.
  await expect(dialog.locator('.draw-objects button[aria-pressed="true"]')).toHaveCount(0);

  // The selection (by the lasso) takes the colour and the width, each in one step.
  await tool(dialog, 'Lasso').click();
  await stroke(page, 'mouse', [[280, 30], [440, 30], [440, 120], [280, 120], [280, 30]]);
  await expect(dialog.locator('.draw-objects button[aria-pressed="true"]')).toHaveCount(1);
  await tool(dialog, 'Blue').click();
  await expect(drawn).toHaveAttribute('stroke', '#1e88e5');
  await tool(dialog, 'Thickness 16').click();
  await expect(drawn).toHaveAttribute('stroke-width', '16');
  await dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: /^Undo \(.*Z\)$/ }).click();
  await expect(drawn).toHaveAttribute('stroke-width', '8');
  await expect(drawn).toHaveAttribute('stroke', '#1e88e5');
  await dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: /^Undo \(.*Z\)$/ }).click();
  await expect(drawn).toHaveAttribute('stroke', '#e53935');
  // Any colour, from the system picker.
  await expect(tool(dialog, 'Other colour')).toBeVisible();
  await bar(dialog).getByLabel('Pick any colour').fill('#123456');
  await expect(tool(dialog, 'Other colour')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(dialog, 'Blue')).toHaveAttribute('aria-pressed', 'false');
  await tool(dialog, 'Pen').click();
  await stroke(page, 'mouse', [[300, 300], [340, 330], [380, 300]]);
  await expect(objects).toHaveCount(5);
  await expect(await shape(dialog, 4)).toHaveAttribute('stroke', '#123456');

  // Clear: everything, no question; undone in one step.
  await tool(dialog, 'Clear').click();
  await expect(objects).toHaveCount(0);
  await expect(page.locator('dialog.ask-dialog')).toHaveCount(0);
  await dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: /^Undo \(.*Z\)$/ }).click();
  await expect(objects).toHaveCount(5);

  // More tools: the toolbar and the properties, then hidden again.
  const more = tool(dialog, 'More tools');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Properties' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download the ink (InkML)' })).toBeVisible();
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle', exact: true })).toBeVisible();
  await more.click();
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('a sketch opens with the symbols and objects panels folded, More tools gives them (DRAW-032)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openInk(page);
  const symbols = dialog.locator('aside.draw-library');
  const objects = dialog.locator('aside.draw-side');
  await expect(symbols).toBeHidden();
  await expect(objects).toBeHidden();
  await tool(dialog, 'More tools').click();
  const tools = dialog.getByRole('toolbar', { name: 'Drawing tools' });
  await tools.getByRole('button', { name: 'Objects', exact: true }).click();
  await expect(objects).toBeVisible();
  await tools.getByRole('button', { name: 'Symbols', exact: true }).click();
  await expect(symbols).toBeVisible();
  expect(errors).toEqual([]);
});

test('a drawing that is not a sketch opens with its panels, as before (DRAW-032)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.getByRole('button', { name: 'Drawing or schematic…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await expect(dialog.locator('aside.draw-library')).toBeVisible();
  await expect(dialog.locator('aside.draw-side')).toBeVisible();
  expect(errors).toEqual([]);
});

test('with the pressure off, a pen draws one width, and the choice is kept on the device (DRAW-027)', async ({ page }) => {
  const errors = await openApp(page);
  let dialog = await openInk(page);
  const pressure = tool(dialog, 'Pressure');
  await expect(pressure).toHaveAttribute('aria-pressed', 'true');
  await stroke(page, 'pen', [[300, 60, 0.2], [340, 90, 0.9], [380, 60, 0.5]]);
  await expect(await shape(dialog, 3)).toHaveAttribute('stroke', 'none');
  await pressure.click();
  await expect(pressure).toHaveAttribute('aria-pressed', 'false');
  await stroke(page, 'pen', [[300, 200, 0.2], [340, 230, 0.9], [380, 200, 0.5]]);
  const flat = await shape(dialog, 4);
  await expect(flat).toHaveAttribute('stroke', '#000000');
  await expect(flat).toHaveAttribute('stroke-width', /\d/);

  // Opened again, after a reload: still off.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Progressive Web Office' })).toBeVisible();
  dialog = await openInk(page);
  await expect(tool(dialog, 'Pressure')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('the lasso selects the strokes half inside the loop, which then move and are deleted (DRAW-028)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openInk(page);
  const stage = dialog.locator('svg.draw-stage');
  const picked = dialog.locator('.draw-objects button[aria-pressed="true"]');
  const lasso = tool(dialog, 'Lasso');
  await stage.focus();
  await stage.press('l');
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(dialog, 'Pen')).toHaveAttribute('aria-pressed', 'false');

  // One point of A's four inside: nothing.
  await stroke(page, 'mouse', [[20, 20], [60, 20], [60, 80], [20, 80], [20, 20]]);
  await expect(picked).toHaveCount(0);
  // Two of A's four: A; B (one of two) too; C not.
  await stroke(page, 'mouse', [[20, 20], [100, 20], [100, 240], [20, 240], [20, 20]]);
  await expect(picked).toHaveCount(2);
  await expect(dialog.locator('.draw-objects button').nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.draw-objects button').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.draw-objects button').nth(2)).toHaveAttribute('aria-pressed', 'false');
  // Nothing drawn by the loops.
  await expect(dialog.locator('.draw-objects button')).toHaveCount(3);

  // Dragged from a selected stroke: both move.
  const a = await shape(dialog, 0);
  const before = (await a.boundingBox())!;
  await stroke(page, 'mouse', [[80, 60], [120, 90], [180, 110]]);
  const after = (await a.boundingBox())!;
  expect(after.x).toBeGreaterThan(before.x + 20);
  expect(after.y).toBeGreaterThan(before.y + 20);
  await expect(picked).toHaveCount(2);
  // Deleted with the key.
  await stage.focus();
  await stage.press('Delete');
  await expect(dialog.locator('.draw-objects button')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the hand moves the view and draws nothing; fit and recentre the view (DRAW-029, DRAW-027)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openInk(page);
  const stage = dialog.locator('svg.draw-stage');
  const scroller = dialog.locator('.draw-scroll');
  const objects = dialog.locator('.draw-objects button');
  for (let i = 0; i < 10; i++) await tool(dialog, 'Zoom in').click();
  await stage.focus();
  await stage.press('h');
  await expect(tool(dialog, 'Hand')).toHaveAttribute('aria-pressed', 'true');
  await scroller.evaluate((el) => {
    el.scrollLeft = 400;
    el.scrollTop = 300;
  });
  const scroll = (): Promise<[number, number]> => scroller.evaluate((el) => [el.scrollLeft, el.scrollTop] as [number, number]);
  const [left, top] = await scroll();
  // A mouse, a pen and a finger: each moves the view.
  await stroke(page, 'mouse', [[300, 200], [280, 190], [260, 180]]);
  const [left2, top2] = await scroll();
  expect(left2).toBeGreaterThan(left + 100);
  expect(top2).toBeGreaterThan(top + 50);
  await stroke(page, 'pen', [[300, 200], [310, 210], [320, 220]]);
  const [left3] = await scroll();
  expect(left3).toBeLessThan(left2 - 50);
  await stroke(page, 'touch', [[300, 200], [290, 200], [280, 200]]);
  const [left4] = await scroll();
  expect(left4).toBeGreaterThan(left3 + 50);
  await expect(objects).toHaveCount(3);
  await expect(dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: /^Undo \(.*Z\)$/ })).toBeDisabled();

  // The view of the drawing: its whole within the visible area, filled in one direction.
  const view = async (): Promise<{ left: number; top: number; width: number; height: number }> =>
    scroller.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const [l, t, rr, b] = [s.paddingLeft, s.paddingTop, s.paddingRight, s.paddingBottom].map(parseFloat) as [number, number, number, number];
      return { left: r.left + l, top: r.top + t, width: el.clientWidth - l - rr, height: el.clientHeight - t - b };
    });
  await tool(dialog, 'Fit to the view').click();
  const v = await view();
  const fitted = (await stage.boundingBox())!;
  expect(fitted.width).toBeLessThanOrEqual(v.width + 1);
  expect(fitted.height).toBeLessThanOrEqual(v.height + 1);
  expect(Math.max(fitted.width / v.width, fitted.height / v.height)).toBeGreaterThan(0.97);
  expect(fitted.x).toBeGreaterThanOrEqual(v.left - 1);
  expect(fitted.y).toBeGreaterThanOrEqual(v.top - 1);

  // Recentre: at the same zoom, the drawing's centre in the middle of the view.
  for (let i = 0; i < 4; i++) await tool(dialog, 'Zoom in').click();
  await scroller.evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = 0;
  });
  const width = (await stage.boundingBox())!.width;
  await tool(dialog, 'Recentre').click();
  const centred = (await stage.boundingBox())!;
  const v2 = await view();
  expect(centred.width).toBeCloseTo(width, 0);
  expect(Math.abs(centred.x + centred.width / 2 - (v2.left + v2.width / 2))).toBeLessThan(2);
  expect(Math.abs(centred.y + centred.height / 2 - (v2.top + v2.height / 2))).toBeLessThan(2);
  expect(errors).toEqual([]);
});

test('✕ keeps the drawing as Done does; Escape still asks first (DRAW-027)', async ({ page }) => {
  const errors = await openApp(page);
  let dialog = await openInk(page);
  await stroke(page, 'pen', [[300, 60, 0.3], [340, 90, 0.8], [380, 60, 0.5]]);
  await tool(dialog, 'Close, keeping the drawing').click();
  await expect(dialog).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  const chunks: Buffer[] = [];
  for await (const c of await (await download).createReadStream()) chunks.push(c as Buffer);
  expect(Buffer.concat(chunks).toString().match(/<trace[ >]/g)).toHaveLength(4);

  // Escape after a change: the question, in the page; kept when declined, closed when accepted.
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  dialog = page.getByRole('dialog', { name: 'Drawing' });
  await stroke(page, 'pen', [[300, 200, 0.3], [340, 230, 0.8]]);
  const stage = dialog.locator('svg.draw-stage');
  await stage.focus();
  await stage.press('Escape');
  expect(await dismiss(page)).toBe('Discard the changes to the drawing?');
  await expect(dialog).toBeVisible();
  await expect(tool(dialog, 'Pen')).toHaveAttribute('aria-pressed', 'true');
  await stage.focus();
  await stage.press('Escape');
  await answer(page);
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** The policy of the Ardoisix desktop window. */
const HOST_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

test('a host opens the editor with the sketch bar, asked or for ink (EMBED-026)', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.route('**/sketch-host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': HOST_CSP },
      body: '<!doctype html><meta charset="utf-8"><title>Host</title><main id="out"></main><script type="module" src="./sketch-host.js"></script>',
    }),
  );
  await page.route('**/sketch-host.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        const manifest = await (await fetch('./embed-manifest.json')).json();
        for (const href of manifest.styles) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
        window.pwo = await import('./embed.js');
        document.body.dataset.api = window.pwo.EMBED_API;
        document.body.dataset.ready = 'yes';
      `,
    }),
  );
  await page.goto('./sketch-host.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');
  await expect(page.locator('body')).toHaveAttribute('data-api', '1.16.0');
  const open = (text: string | null, options: object): Promise<void> =>
    page.evaluate(
      ([text, options]) => {
        const pwo = (window as unknown as { pwo: { editDrawing(host: HTMLElement, t: string | null, o: object): Promise<string | null> } }).pwo;
        delete document.body.dataset.result;
        void pwo.editDrawing(document.body, text as string | null, options as object).then((out) => (document.body.dataset.result = out ?? 'null'));
      },
      [text, options] as const,
    );
  const result = async (): Promise<string> => {
    await expect(page.locator('body')).toHaveAttribute('data-result', /./);
    return (await page.locator('body').getAttribute('data-result'))!;
  };

  // Asked for: a new sketch on the whole window.
  await open(null, { sketch: true, full: true, title: 'Sketch' });
  let dialog = page.getByRole('dialog', { name: 'Sketch' });
  await expect(bar(dialog)).toBeVisible();
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeHidden();
  await stroke(page, 'pen', [[60, 60, 0.4], [120, 90, 0.8], [180, 60, 0.5]]);
  await tool(dialog, 'Close, keeping the drawing').click();
  expect(await result()).toMatch(/^<svg /);

  // Ink, without saying: the sketch bar.
  await open(INK, { title: 'Ink' });
  dialog = page.getByRole('dialog', { name: 'Ink' });
  await expect(bar(dialog)).toBeVisible();
  await tool(dialog, 'Close, keeping the drawing').click();
  expect(await result()).toContain('<ink xmlns="http://www.w3.org/2003/InkML"');

  // Ink, refused; a drawing, not asked: the toolbar as before.
  await open(INK, { sketch: false, title: 'Ink' });
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await expect(bar(dialog)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe('null');
  await open(null, { title: 'Plain' });
  dialog = page.getByRole('dialog', { name: 'Plain' });
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await expect(bar(dialog)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(problems).toEqual([]);
});

test('records timed pen, mouse and drawing touch samples, including the pause and lift (DRAW-035)', async ({ page }) => {
  await openApp(page);
  let dialog = await openInk(page);
  const draw = (pointerType: string, start: number) => dialog.locator('svg.draw-stage').evaluate((svg, { pointerType, start }) => {
    const bounds = svg.getBoundingClientRect();
    const event = (type: string, ms: number, x: number, pressure: number) => {
      const e = new PointerEvent(type, {
        pointerType, pointerId: 7, isPrimary: true, bubbles: true, button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerup' ? 0 : 1, clientX: bounds.left + 40 + x, clientY: bounds.top + 55,
        pressure, tiltX: pointerType === 'pen' ? 12 : 0,
      });
      Object.defineProperty(e, 'timeStamp', { value: start + ms });
      return e;
    };
    svg.dispatchEvent(event('pointerdown', 0, 0, 0.25));
    const move = event('pointermove', 95, 10, 0.75);
    Object.defineProperty(move, 'getCoalescedEvents', { value: () => [event('pointermove', 8, 5, 0.5), move] });
    svg.dispatchEvent(move);
    svg.dispatchEvent(event('pointerup', 120, 14, 0));
  }, { pointerType, start });
  await draw('touch', 10_000);
  await draw('mouse', 10_400);
  await tool(dialog, 'Pressure').click();
  await draw('pen', 10_900);
  await tool(dialog, 'Pressure').click();
  await draw('pen', 11_250);
  const exportInk = async (): Promise<string> => {
    await tool(dialog, 'More tools').click();
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download the ink (InkML)' }).click();
    const chunks: Buffer[] = [];
    for await (const chunk of (await (await download).createReadStream())!) chunks.push(chunk);
    return Buffer.concat(chunks).toString();
  };
  const xml = await exportInk();
  const captured = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const byId = (id: string | null) => [...doc.querySelectorAll('*')].find((el) => '#' + el.getAttribute('xml:id') === id);
    return [...doc.querySelectorAll('trace')].slice(3).map((trace) => {
      const context = byId(trace.getAttribute('contextRef'));
      const channels = [...(byId(context?.getAttribute('traceFormatRef') ?? null)?.children ?? [])].map((c) => c.getAttribute('name'));
      const points = trace.textContent!.split(',').map(p => p.trim().split(/\s+/).map(Number));
      return { offset: trace.getAttribute('timeOffset'), times: points.map(p => p[channels.indexOf('T')]), channels };
    });
  }, xml);
  expect(captured.map(t => t.offset)).toEqual(['0', '400', '900', '1250']);
  for (const t of captured) expect(t.times).toEqual([0, 8, 95, 120]);
  expect(captured.map(t => t.channels)).toEqual([
    ['X', 'Y', 'T'], ['X', 'Y', 'T'], ['X', 'Y', 'T', 'OTx', 'OTy'], ['X', 'Y', 'F', 'T', 'OTx', 'OTy'],
  ]);
  // The next edit can take place days later, or with a different browser clock.
  await page.reload();
  await openFile(page, 'timed.inkml', xml, 'application/inkml+xml');
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  dialog = page.getByRole('dialog', { name: 'Drawing' });
  await draw('mouse', 250);
  const reopened = await exportInk();
  const sessions = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const refs = new Map([...doc.querySelectorAll('context')].map(c => ['#' + c.getAttribute('xml:id'), c.getAttribute('timestampRef')]));
    return [...doc.querySelectorAll('trace')].map(t => [t.getAttribute('timeOffset'), refs.get(t.getAttribute('contextRef') ?? '') ?? null]);
  }, reopened);
  expect(sessions.slice(0, 3)).toEqual([[null, null], [null, null], [null, null]]);
  expect(sessions.slice(3)).toEqual([
    ['0', '#pwo-session-1'], ['400', '#pwo-session-1'], ['900', '#pwo-session-1'],
    ['1250', '#pwo-session-1'], ['0', '#pwo-session-2'],
  ]);
});
