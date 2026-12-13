import { expect, test, type Page } from '@playwright/test';
import { unzipSync, strFromU8 } from 'fflate';
import { openApp, openFile, saveAs } from './helpers';

/** The centre of a placed symbol, from its transform. */
async function centre(page: Page, name: string): Promise<[number, number]> {
  const id = await page.locator('.draw-objects button', { hasText: name }).getAttribute('data-id');
  const t = await page.locator(`.draw-content g[data-id="${id}"]`).getAttribute('transform');
  const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(t ?? '')!;
  return [Number(m[1]), Number(m[2])];
}

/** Screen coordinates of a drawing point. */
async function screen(page: Page, [x, y]: [number, number]): Promise<[number, number]> {
  const stage = page.locator('svg.draw-stage');
  const box = (await stage.boundingBox())!;
  const [, , w, h] = ((await stage.getAttribute('viewBox')) ?? '').split(' ').map(Number) as [number, number, number, number];
  return [box.x + (x * box.width) / w, box.y + (y * box.height) / h];
}

test('draws a schematic with symbols and wires, inserted in a document and edited again (DRAW-001..DRAW-007, DRAW-011)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('button', { name: 'Drawing or schematic…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });

  // DRAW-005: symbols found by name, placed with a numbered reference.
  await dialog.getByLabel('Search a symbol…').fill('resistor');
  await dialog.getByRole('listitem', { name: 'Resistor', exact: true }).click();
  await dialog.getByLabel('Value').fill('4k7');
  await dialog.getByLabel('Value').press('Enter');
  await expect(dialog.locator('.draw-content')).toContainText('4.7 kΩ');
  await dialog.getByLabel('Search a symbol…').fill('capacitor');
  await dialog.getByRole('listitem', { name: 'Capacitor', exact: true }).click();
  // DRAW-011: moved with the keyboard, a grid step at a time.
  const stage = dialog.locator('svg.draw-stage');
  const before = await centre(page, 'Capacitor C1');
  for (let i = 0; i < 8; i++) await stage.press('ArrowRight');
  const c = await centre(page, 'Capacitor C1');
  expect(c[0]).toBe(before[0] + 80);
  const r = await centre(page, 'Resistor R1');

  // DRAW-006: a wire from pin to pin, kept connected when the capacitor moves.
  await dialog.getByRole('button', { name: 'Wire' }).click();
  const a = await screen(page, [r[0] + 30, r[1]]);
  const b = await screen(page, [c[0] - 30, c[1]]);
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(b[0] - 10, b[1], { steps: 4 });
  await page.mouse.move(...b, { steps: 2 });
  await page.mouse.up();
  const wire = dialog.locator('.draw-content polyline');
  await expect(wire).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Select and move' }).click();
  await dialog.locator('.draw-objects button', { hasText: 'Capacitor C1' }).click();
  await dialog.locator('.draw-objects button', { hasText: 'Capacitor C1' }).press('ArrowDown');
  await dialog.locator('.draw-objects button', { hasText: 'Capacitor C1' }).press('ArrowDown');
  const points = (await wire.getAttribute('points'))!.split(' ');
  expect(points[0]).toBe(`${r[0] + 30},${r[1]}`);
  expect(points[points.length - 1]).toBe(`${c[0] - 30},${c[1] + 20}`);

  // Deleted, then back with undo.
  await stage.focus();
  await stage.press('Delete');
  await expect(dialog.locator('.draw-objects button', { hasText: 'Capacitor C1' })).toHaveCount(0);
  await stage.press('Control+z');
  await expect(dialog.locator('.draw-objects button', { hasText: 'Capacitor C1' })).toHaveCount(1);

  // DRAW-001: a rectangle drawn with the mouse.
  await dialog.getByRole('button', { name: 'Rectangle' }).click();
  const p = await screen(page, [40, 40]);
  await page.mouse.move(...p);
  await page.mouse.down();
  await page.mouse.move(p[0] + 60, p[1] + 40, { steps: 3 });
  await page.mouse.up();
  await expect(dialog.locator('.draw-objects button', { hasText: 'Rectangle' })).toHaveCount(1);
  await expect(dialog.getByLabel('Value')).toBeHidden();

  if (process.env.SCREENSHOTS) await page.screenshot({ path: 'test-results/drawing.png' });
  // DRAW-009: the netlist and the bill of materials.
  const net = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Netlist (SPICE)' }).click();
  const netFile = await net;
  expect(netFile.suggestedFilename()).toBe('schematic.cir');
  const text = (await import('node:fs')).readFileSync((await netFile.path())!, 'utf8');
  expect(text).toMatch(/^R1 N\d+ N\d+ 4\.7k$/m);
  expect(text).toMatch(/^C1 N\d+ N\d+ 1u$/m);
  const bom = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Bill of materials' }).click();
  expect((await import('node:fs')).readFileSync((await (await bom).path())!, 'utf8')).toContain('1,R1,Resistor,4.7 kΩ');
  // DRAW-021: the schematic as a PDF page, in vectors, its text searchable (Ω from the Symbol font).
  const pdf = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PDF' }).click();
  const pdfFile = await pdf;
  expect(pdfFile.suggestedFilename()).toBe('drawing.pdf');
  const { PDFDocument, PDFName, decodePDFRawStream } = await import('@pdfme/pdf-lib');
  type Dict = import('@pdfme/pdf-lib').PDFDict;
  const pdfDoc = await PDFDocument.load(new Uint8Array((await import('node:fs')).readFileSync((await pdfFile.path())!)));
  expect(pdfDoc.getPageCount()).toBe(1);
  const xobjects = pdfDoc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject')) as Dict;
  const form = xobjects.lookup(xobjects.keys()[0]!) as import('@pdfme/pdf-lib').PDFRawStream;
  const ops = new TextDecoder().decode(decodePDFRawStream(form).decode());
  expect(ops).toContain('/F5 ');
  expect(ops).not.toContain('/Im1');
  await dialog.getByLabel('Description').fill('An RC circuit');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  // DRAW-007: a picture of the document, opened again by a double click.
  const img = page.locator('.doc-page img[alt="An RC circuit"]');
  await expect(img).toBeVisible();
  await img.dblclick();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.draw-objects button', { hasText: 'Resistor R1 4.7 kΩ' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // DRAW-003: kept as an SVG holding the editable drawing.
  const odt = unzipSync(new Uint8Array((await saveAs(page, 'OpenDocument text (.odt)')).data));
  const svg = Object.entries(odt).find(([p]) => p.endsWith('.svg'));
  expect(svg).toBeDefined();
  expect(strFromU8(svg![1])).toContain('<metadata id="pwo-drawing">');
  // Word gets a PNG version beside the SVG.
  const docx = unzipSync(new Uint8Array((await saveAs(page, 'Word document (.docx)')).data));
  expect(Object.keys(docx).filter((p) => p.startsWith('word/media/')).sort()).toEqual(['word/media/image1.png', 'word/media/image1.svg']);
  expect(docx['word/media/image1.png']!.length).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
});

test('drawing and painting have the whole window, their tools folded away, and the command palette (DRAW-022)', async ({ page }) => {
  const errors = await openApp(page);
  const viewport = page.viewportSize()!;
  await page.getByRole('button', { name: 'New drawing or schematic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  const whole = (await dialog.boundingBox())!;
  expect([whole.x, whole.y, whole.width, whole.height]).toEqual([0, 0, viewport.width, viewport.height]);
  // Folded: only a small bar is left over the drawing.
  await dialog.getByRole('button', { name: 'Hide the tools' }).click();
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' })).toBeHidden();
  expect((await dialog.locator('.draw-chrome').boundingBox())!.width).toBeLessThan(viewport.width / 2);
  // The tools out of sight are commands of the palette.
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Commands' });
  await palette.getByRole('combobox').fill('Ellipse');
  await palette.getByRole('combobox').press('Enter');
  await expect(palette).toBeHidden();
  await dialog.getByRole('button', { name: 'Show the tools' }).click();
  await expect(dialog.getByRole('button', { name: 'Ellipse' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'New painting' }).click();
  const paint = page.getByRole('dialog', { name: 'Painting' });
  expect((await paint.boundingBox())!.width).toBe(viewport.width);
  await paint.getByRole('button', { name: 'Commands', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Commands' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Commands' }).getByRole('combobox').fill('Eraser');
  await page.getByRole('dialog', { name: 'Commands' }).getByRole('combobox').press('Enter');
  await expect(paint.getByRole('button', { name: 'Eraser' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('puts a drawing on a slide, edited again by a double click (DRAW-007)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New presentation' }).click();
  await page.getByRole('button', { name: 'Drawing or schematic…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await dialog.getByLabel('Library').selectOption({ label: 'Flowcharts (ISO 5807)' });
  await dialog.getByRole('listitem', { name: 'Decision' }).click();
  await dialog.getByLabel('Value').fill('x > 0 ?');
  await dialog.getByLabel('Value').press('Enter');
  await dialog.getByRole('button', { name: 'Fit to the content' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const img = page.locator('.stage img');
  await expect(img).toBeVisible();
  await img.dblclick();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.draw-objects button', { hasText: 'Decision x > 0 ?' })).toHaveCount(1);
  expect(await dialog.getByLabel('Width').inputValue()).toBe('140');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(errors).toEqual([]);
});

test('a component dragged from inside its body; wheel zoom, middle-button and two-finger pan, pinch (DRAW-018, DRAW-019)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('button', { name: 'Drawing or schematic…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await dialog.getByLabel('Search a symbol…').fill('block');
  await dialog.getByRole('listitem', { name: 'Block (transfer function)', exact: true }).click();
  const before = await centre(page, 'Block');
  // Pressed in the middle of the empty box, not on its lines: it moves.
  const from = await screen(page, before);
  const to = await screen(page, [before[0] + 100, before[1] + 50]);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  expect(await centre(page, 'Block')).toEqual([before[0] + 100, before[1] + 50]);
  await expect(dialog.locator('.draw-band')).toHaveCount(0);

  // The wheel zooms, keeping the point under the pointer in place (once the drawing is larger than the view).
  const zoom = dialog.locator('.draw-zoom');
  for (let i = 0; i < 4; i++) await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await dialog.locator('.draw-scroll').evaluate((el) => {
    el.scrollLeft = el.scrollWidth / 2 - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight / 2 - el.clientHeight / 2;
  });
  const view = (await dialog.locator('.draw-scroll').boundingBox())!;
  const under: [number, number] = [view.x + view.width / 2, view.y + view.height / 2];
  const pointAt = await page.evaluate(([x, y]) => {
    const svg = document.querySelector('svg.draw-stage')!;
    const r = svg.getBoundingClientRect();
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as number[];
    return [((x! - r.left) / r.width) * w!, ((y! - r.top) / r.height) * h!] as [number, number];
  }, under);
  const shownBefore = await zoom.textContent();
  await page.mouse.move(...under);
  await page.mouse.wheel(0, -300);
  await expect(zoom).not.toHaveText(shownBefore!);
  const again = await screen(page, pointAt);
  expect(Math.abs(again[0] - under[0])).toBeLessThan(3);
  expect(Math.abs(again[1] - under[1])).toBeLessThan(3);
  await page.mouse.wheel(0, 200);

  // The middle button pans.
  const scroller = dialog.locator('.draw-scroll');
  await scroller.evaluate((el) => (el.scrollLeft = 200));
  const left = await scroller.evaluate((el) => el.scrollLeft);
  await page.mouse.move(under[0], under[1]);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(under[0] + 80, under[1], { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBeLessThan(left - 40);

  // Two fingers on a touch screen: pinched apart, it zooms in.
  const shown = await zoom.textContent();
  await scroller.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    const fire = (type: string, id: number, x: number): void => {
      el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true, cancelable: true, isPrimary: id === 1 }));
    };
    fire('pointerdown', 1, cx - 20);
    fire('pointerdown', 2, cx + 20);
    for (let k = 1; k <= 5; k++) {
      fire('pointermove', 1, cx - 20 - k * 10);
      fire('pointermove', 2, cx + 20 + k * 10);
    }
    fire('pointerup', 1, cx - 70);
    fire('pointerup', 2, cx + 70);
  });
  const pct = (s: string | null): number => Number(s?.replace(/\D/g, ''));
  expect(pct(await zoom.textContent())).toBeGreaterThan(pct(shown) * 2);
  // Nothing was drawn or moved by the fingers.
  expect(await centre(page, 'Block')).toEqual([before[0] + 100, before[1] + 50]);
  expect(errors).toEqual([]);
});

/** A point of the drawing, and the pressure of the pen there. */
type Reading = [number, number, number?];

/**
 * DRAW-023, DRAW-024: a stroke made of pointer events, as a pen, a finger or
 * a mouse gives them; `coalesced`, the moves in one event, as a browser gives
 * them for a fast gesture; `eraser`, with the eraser end of the pen.
 */
async function stroke(page: Page, pointerType: 'pen' | 'touch' | 'mouse', readings: Reading[], opts: { coalesced?: boolean; eraser?: boolean; id?: number } = {}): Promise<void> {
  await page.evaluate(
    ({ pointerType, readings, opts }) => {
      const svg = document.querySelector('svg.draw-stage')!;
      const r = svg.getBoundingClientRect();
      const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
      const screen = readings.map(([x, y, p]) => ({ clientX: r.left + (x * r.width) / w, clientY: r.top + (y * r.height) / h, pressure: p ?? (pointerType === 'mouse' ? 0.5 : 0.5) }));
      const buttons = opts.eraser ? 32 : 1;
      const base = { pointerId: opts.id ?? (pointerType === 'pen' ? 7 : pointerType === 'touch' ? 3 : 1), pointerType, isPrimary: true, bubbles: true, cancelable: true, composed: true };
      const ev = (type: string, at: (typeof screen)[number], init: PointerEventInit = {}): PointerEvent => new PointerEvent(type, { ...base, ...at, ...init });
      const target = (at: (typeof screen)[number]): Element => document.elementFromPoint(at.clientX, at.clientY) ?? svg;
      const first = screen[0]!;
      const down = target(first);
      down.dispatchEvent(ev('pointerdown', first, { button: opts.eraser ? 5 : 0, buttons }));
      const rest = screen.slice(1);
      if (opts.coalesced && rest.length) {
        const last = rest[rest.length - 1]!;
        down.dispatchEvent(ev('pointermove', last, { button: -1, buttons, coalescedEvents: rest.map((at) => ev('pointermove', at, { button: -1, buttons })) } as PointerEventInit));
      } else for (const at of rest) down.dispatchEvent(ev('pointermove', at, { button: -1, buttons }));
      const end = screen[screen.length - 1]!;
      down.dispatchEvent(ev('pointerup', end, { button: opts.eraser ? 5 : 0, buttons: 0, pressure: 0 }));
    },
    { pointerType, readings, opts },
  );
}

test('a pen draws as wide as it presses, all of a fast stroke kept; then a finger moves the view (DRAW-023)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New drawing or schematic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await dialog.getByRole('button', { name: 'Freehand' }).click();
  const strokes = dialog.locator('.draw-objects button', { hasText: 'Freehand' });

  // No pen seen yet: a finger draws, as before, a stroke of the same width all along.
  await stroke(page, 'touch', [[40, 40], [80, 60], [120, 40]]);
  await expect(strokes).toHaveCount(1);
  await expect(dialog.locator('.draw-content path[stroke-width]')).toHaveCount(1);

  // A pen: a filled outline, every point of the fast gesture kept.
  await stroke(page, 'pen', [[40, 120, 0.1], [60, 140, 0.3], [80, 120, 0.6], [100, 140, 0.9], [120, 120, 1], [140, 140, 0.5]], { coalesced: true });
  await expect(strokes).toHaveCount(2);
  const outline = dialog.locator('.draw-content path[stroke="none"]');
  await expect(outline).toHaveCount(1);
  await expect(outline).toHaveAttribute('fill', '#000000');
  const d = (await outline.getAttribute('d'))!;
  expect(d).toMatch(/Z$/);
  // Four points between the ends, on each side of the stroke.
  expect(d.match(/Q/g)!.length).toBeGreaterThanOrEqual(8);

  // Once a pen has been seen, a finger (a palm) does not draw: it moves the view.
  for (let i = 0; i < 4; i++) await dialog.getByRole('button', { name: 'Zoom in' }).click();
  const scroller = dialog.locator('.draw-scroll');
  await scroller.evaluate((el) => {
    el.scrollLeft = 300;
    el.scrollTop = 200;
  });
  const [left, top] = await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await stroke(page, 'touch', [[200, 200], [220, 210], [240, 220], [260, 230]]);
  await expect(strokes).toHaveCount(2);
  const [left2, top2] = await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  expect(left2).toBeLessThan(left - 50);
  expect(top2).toBeLessThan(top - 20);
  // The pen still draws.
  await stroke(page, 'pen', [[300, 200, 0.4], [340, 220, 0.6]]);
  await expect(strokes).toHaveCount(3);
  // A palm put down while the pen draws neither ends nor bends the stroke, nor moves the view.
  const view = await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await page.evaluate(() => {
    const svg = document.querySelector('svg.draw-stage')!;
    const r = svg.getBoundingClientRect();
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
    const fire = (type: string, pointerType: string, id: number, x: number, y: number, buttons: number): void => {
      svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType, isPrimary: true, bubbles: true, cancelable: true, clientX: r.left + (x * r.width) / w, clientY: r.top + (y * r.height) / h, pressure: buttons ? 0.5 : 0, button: type === 'pointermove' ? -1 : 0, buttons }));
    };
    fire('pointerdown', 'pen', 8, 200, 260, 1);
    fire('pointermove', 'pen', 8, 220, 270, 1);
    fire('pointerdown', 'touch', 4, 400, 300, 1);
    fire('pointermove', 'touch', 4, 420, 320, 1);
    fire('pointermove', 'pen', 8, 240, 260, 1);
    fire('pointerup', 'touch', 4, 420, 320, 0);
    fire('pointermove', 'pen', 8, 260, 270, 1);
    fire('pointerup', 'pen', 8, 260, 270, 0);
  });
  await expect(strokes).toHaveCount(4);
  expect(await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual(view);
  const last = await dialog.locator('.draw-objects button', { hasText: 'Freehand' }).last().getAttribute('data-id');
  const box = (await dialog.locator(`.draw-content path[data-id="${last}"]`).evaluate((el) => {
    const b = (el as SVGGraphicsElement).getBBox();
    return [b.x, b.y, b.x + b.width, b.y + b.height];
  }))!;
  // From the pen's first point to its last, far from the palm.
  expect(box[0]).toBeGreaterThan(190);
  expect(box[2]).toBeLessThan(270);
  expect(box[3]).toBeLessThan(290);
  expect(errors).toEqual([]);
});

test('the eraser, the tool or the end of a pen, takes whole strokes and is undone (DRAW-024)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New drawing or schematic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  const stage = dialog.locator('svg.draw-stage');
  const objects = dialog.locator('.draw-objects button');
  const strokes = dialog.locator('.draw-objects button', { hasText: 'Freehand' });
  // The tools, not the objects of the list named the same.
  const tool = (name: string) => dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name, exact: true });
  await tool('Freehand').click();
  await stroke(page, 'mouse', [[40, 60], [100, 70], [160, 60], [220, 70]]);
  await stroke(page, 'mouse', [[40, 160], [100, 170], [160, 160], [220, 170]]);
  await tool('Rectangle').click();
  const a = await screen(page, [300, 40]);
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(a[0] + 80, a[1] + 60, { steps: 3 });
  await page.mouse.up();
  await expect(strokes).toHaveCount(2);
  await expect(objects).toHaveCount(3);

  // The eraser tool, dragged across the first stroke and the rectangle: the stroke goes, the rectangle stays.
  const eraser = tool('Eraser');
  await eraser.click();
  await expect(eraser).toHaveAttribute('aria-pressed', 'true');
  const from = await screen(page, [100, 20]);
  const to = await screen(page, [100, 110]);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
  const across = [await screen(page, [280, 70]), await screen(page, [400, 70])];
  await page.mouse.move(...across[0]!);
  await page.mouse.down();
  await page.mouse.move(...across[1]!, { steps: 5 });
  await page.mouse.up();
  await expect(strokes).toHaveCount(1);
  await expect(dialog.locator('.draw-objects button', { hasText: 'Rectangle' })).toHaveCount(1);
  // Undone like any edit.
  await stage.focus();
  await stage.press('Control+z');
  await expect(strokes).toHaveCount(2);

  // The keyboard picks the eraser too.
  await tool('Select and move').click();
  await stage.focus();
  await stage.press('e');
  await expect(eraser).toHaveAttribute('aria-pressed', 'true');

  // The eraser end of a pen erases whatever the tool, drawing nothing.
  await tool('Freehand').click();
  await stroke(page, 'pen', [[100, 140], [100, 150], [100, 190]], { eraser: true });
  await expect(strokes).toHaveCount(1);
  await expect(objects).toHaveCount(2);
  expect(errors).toEqual([]);
});

/** The file saved by the Save button, as a download. */
async function saved(page: Page): Promise<{ name: string; text: string }> {
  const download = page.waitForEvent('download');
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  const d = await download;
  const chunks: Buffer[] = [];
  for await (const c of await d.createReadStream()) chunks.push(c as Buffer);
  return { name: d.suggestedFilename(), text: Buffer.concat(chunks).toString() };
}

test('an InkML file opens as freehand strokes, is saved as InkML, and the ink of a drawing is downloaded as InkML (DRAW-025)', async ({ page }) => {
  const errors = await openApp(page);
  const ink = `<?xml version="1.0" encoding="UTF-8"?>
<ink xmlns="http://www.w3.org/2003/InkML">
  <traceFormat>
    <channel name="X" type="decimal"/>
    <channel name="Y" type="decimal"/>
    <channel name="F" type="decimal" min="0" max="1"/>
  </traceFormat>
  <trace>40 40 0.2, 80 60 0.6, 120 40 1, 160 60 0.4</trace>
  <trace>40 120 0.5, 120 140 0.9</trace>
</ink>`;
  await openFile(page, 'notes.inkml', ink, 'application/inkml+xml');
  await expect(page.locator('.picture-view img')).toBeVisible();
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await expect(dialog.locator('.draw-objects button', { hasText: 'Freehand' })).toHaveCount(2);
  // As wide as the pen pressed: filled outlines.
  await expect(dialog.locator('.draw-content path[stroke="none"]')).toHaveCount(2);
  // EMBED-026: with the sketch bar, its pen chosen; the full toolbar behind "More tools".
  const sketch = dialog.getByRole('toolbar', { name: 'Sketch tools' });
  await expect(sketch.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sketch.getByRole('button', { name: 'More tools' }).click();
  await expect(dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Freehand', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // The ink of the drawing, downloaded as InkML.
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download the ink (InkML)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('drawing.inkml');
  const chunks: Buffer[] = [];
  for await (const c of await file.createReadStream()) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(text).toContain('<ink xmlns="http://www.w3.org/2003/InkML">');
  expect(text).toContain('<channel name="F"');
  expect(text.match(/<trace[ >]/g)).toHaveLength(2);

  // A stroke more: still ink, saved as InkML.
  // (The drawing is as large as the ink: 180 × 160.)
  await stroke(page, 'pen', [[60, 90, 0.3], [100, 100, 0.8], [140, 90, 0.5]]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  const again = await saved(page);
  expect(again.name).toBe('notes.inkml');
  expect(again.text.match(/<trace[ >]/g)).toHaveLength(3);

  // A shape added: the ink becomes an SVG drawing.
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  await dialog.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name: 'More tools' }).click();
  await dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const a = await screen(page, [90, 5]);
  const b = await screen(page, [150, 30]);
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 3 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const svg = await saved(page);
  expect(svg.name).toBe('notes.svg');
  expect(svg.text).toContain('<metadata id="pwo-drawing">');
  expect(svg.text).toContain('<metadata id="pwo-ink"><ink xmlns="http://www.w3.org/2003/InkML">');
  expect(errors).toEqual([]);
});

test('DRAW-033 opens a native InkML file, draws another stroke and saves the annotated original traces', async ({ page }) => {
  await openApp(page);
  const source =
    '<ink xmlns="http://www.w3.org/2003/InkML"><annotation type="title">Moon</annotation><trace xml:id="arc">10 10, 25 25</trace></ink>';
  await openFile(page, 'moon.inkml', source, 'application/inkml+xml');
  await page.getByRole('button', { name: 'Stroke timeline' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stroke timeline' });
  await dialog.getByRole('button', { name: 'Add stroke' }).click();
  const box = (await dialog.getByRole('img', { name: 'Stroke preview' }).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const file = await saved(page);
  expect(file.name).toBe('moon.inkml');
  const xml = file.text;
  expect(xml).toContain('<annotation type="title">Moon</annotation>');
  expect(xml).toContain('<trace xml:id="arc">10 10, 25 25</trace>');
  expect(xml.match(/<trace[ >]/g)).toHaveLength(2);
  expect(xml).not.toContain('name="T"');
});

test('DRAW-036 reads a reopened recording at its sample times and pauses in the gap', async ({page}) => {
  await openApp(page);
  const source = '<ink xmlns="http://www.w3.org/2003/InkML"><definitions><timestamp xml:id="session"/><traceFormat xml:id="xyT"><channel name="X"/><channel name="Y"/><channel name="T" units="ms"/></traceFormat><context xml:id="c" traceFormatRef="#xyT" timestampRef="#session"/></definitions>' +
    '<trace contextRef="#c" timeOffset="0">0 0 0,10 10 100</trace><trace contextRef="#c" timeOffset="800">20 20 0,30 30 100</trace></ink>';
  await openFile(page,'recording.inkml',source,'application/inkml+xml');
  await page.getByRole('button',{name:'Replay recorded ink'}).click();
  const dialog = page.getByRole('dialog',{name:'Replay recorded ink'});
  const seek = dialog.getByRole('slider');
  await expect(seek).toHaveAttribute('max','900');
  await page.clock.install();
  await dialog.getByRole('button',{name:'Play sequence'}).click();
  await page.clock.runFor(450);
  await dialog.getByRole('button',{name:'Pause sequence'}).click();
  await expect(dialog.locator('svg path')).toHaveCount(1);
  const value = await seek.inputValue();
  await page.clock.runFor(600);
  expect(await seek.inputValue()).toBe(value);
  await seek.press('End');
  await expect(dialog.locator('svg path')).toHaveCount(2);
  await dialog.press('Escape');
  await expect(dialog).toHaveCount(0);
});
