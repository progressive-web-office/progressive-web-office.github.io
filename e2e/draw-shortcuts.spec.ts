import { expect, test, type Locator, type Page } from '@playwright/test';
import { openApp, openFile } from './helpers';

/** The drawing editor, opened from the start screen. */
async function openEditor(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'New drawing or schematic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await expect(dialog.locator('svg.draw-stage')).toBeFocused();
  return dialog;
}

const toolbar = (dialog: Locator): Locator => dialog.getByRole('toolbar', { name: 'Drawing tools' });
const toolButton = (dialog: Locator, name: string): Locator => toolbar(dialog).getByRole('button', { name, exact: true });
/** The tool chosen, as the stage tells it. */
const toolOf = (dialog: Locator): Promise<string | null> => dialog.locator('svg.draw-stage').getAttribute('data-tool');

/** A key typed as another layout gives it: the character and Shift as they come (AZERTY: Shift+à is "0"). */
async function typeKey(dialog: Locator, key: string, shiftKey = false): Promise<void> {
  await dialog.locator('svg.draw-stage').evaluate((svg, [key, shiftKey]) => {
    svg.dispatchEvent(new KeyboardEvent('keydown', { key: key as string, shiftKey: shiftKey as boolean, bubbles: true, cancelable: true }));
  }, [key, shiftKey] as const);
}

/** The transform of the symbol named. */
async function transformOf(dialog: Locator, name: string): Promise<string> {
  const id = await dialog.locator('.draw-objects button', { hasText: name }).getAttribute('data-id');
  return (await dialog.locator(`.draw-content g[data-id="${id}"]`).getAttribute('transform')) ?? '';
}

test('a key for every tool, each named in its tooltip; lasso and hand in the full toolbar too (DRAW-030, DRAW-031)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openEditor(page);
  const stage = dialog.locator('svg.draw-stage');
  const keys: [string, string, string][] = [
    ['p', 'free', 'Freehand'],
    ['Shift+P', 'highlight', 'Highlight'],
    ['e', 'eraser', 'Eraser'],
    ['b', 'rect', 'Rectangle'],
    ['o', 'ellipse', 'Ellipse'],
    ['Shift+L', 'line', 'Line'],
    ['a', 'arrow', 'Arrow'],
    ['t', 'text', 'Text'],
    ['w', 'wire', 'Wire'],
    ['l', 'lasso', 'Lasso'],
    ['h', 'hand', 'Hand'],
    ['v', 'select', 'Select and move'],
  ];
  for (const [key, tool, name] of keys) {
    await stage.press(key);
    expect([key, await toolOf(dialog)]).toEqual([key, tool]);
    await expect(toolButton(dialog, name)).toHaveAttribute('aria-pressed', 'true');
    // The tooltip names the key.
    const notation = key.length === 1 ? key.toUpperCase() : key;
    expect(await toolButton(dialog, name).getAttribute('title')).toMatch(new RegExp(`\\(${notation.replace(/[+]/g, '\\+')}(, Space)?\\)$`));
  }
  // Caps Lock on: still the tool of the letter, not the one of Shift.
  await typeKey(dialog, 'P');
  expect(await toolOf(dialog)).toBe('free');
  // The commands' tooltips name their keys.
  for (const [name, key] of [
    ['Rotate clockwise', 'R'], ['Rotate counter-clockwise', 'Shift+R'], ['Mirror left to right', 'M'], ['Mirror top to bottom', 'Shift+M'],
    ['Bring to front', 'Ctrl+]'], ['Send to back', 'Ctrl+['], ['Show the grid', 'G'], ['Snap to the grid', 'Shift+G'],
    ['Zoom in', '+'], ['Zoom out', '−'], ['Fit to the view', '0'], ['Search the symbols', '/'],
  ] as const) expect(await toolButton(dialog, name).getAttribute('title')).toContain(`(${key})`);
  expect(errors).toEqual([]);
});

test('keys turn, mirror and order the selection, switch the grid and the snap, zoom and search the symbols (DRAW-030)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openEditor(page);
  const stage = dialog.locator('svg.draw-stage');
  await dialog.getByLabel('Search a symbol…').fill('resistor');
  await dialog.getByRole('listitem', { name: 'Resistor', exact: true }).click();
  await dialog.getByLabel('Search a symbol…').fill('npn');
  await dialog.getByRole('listitem', { name: 'NPN transistor', exact: true }).click();
  await expect(stage).toBeFocused();

  // R clockwise, Shift+R back; M left to right, Shift+M top to bottom.
  await stage.press('r');
  expect(await transformOf(dialog, 'NPN transistor')).toMatch(/rotate\(90\)$/);
  await stage.press('Shift+R');
  await stage.press('Shift+R');
  expect(await transformOf(dialog, 'NPN transistor')).toMatch(/rotate\(270\)$/);
  await stage.press('r');
  expect(await transformOf(dialog, 'NPN transistor')).toMatch(/\)$/);
  expect(await transformOf(dialog, 'NPN transistor')).not.toContain('rotate');
  await stage.press('m');
  expect(await transformOf(dialog, 'NPN transistor')).toMatch(/\) scale\(-1 1\)$/);
  await stage.press('m');
  await stage.press('Shift+M');
  expect(await transformOf(dialog, 'NPN transistor')).toMatch(/rotate\(180\) scale\(-1 1\)$/);
  await stage.press('Shift+M');
  expect(await transformOf(dialog, 'NPN transistor')).not.toMatch(/rotate|scale/);

  // Ctrl+[ sends the transistor to the back, Ctrl+] brings it to the front.
  const names = (): Promise<string[]> => dialog.locator('.draw-objects button').allTextContents();
  expect((await names())[1]).toMatch(/^NPN/);
  await stage.press('Control+BracketLeft');
  expect((await names())[0]).toMatch(/^NPN/);
  await stage.press('Control+BracketRight');
  expect((await names())[1]).toMatch(/^NPN/);

  // G shows the grid, Shift+G switches the snap.
  const grid = dialog.locator('svg.draw-stage > rect[fill="url(#draw-grid)"]');
  const gridOn = await toolButton(dialog, 'Show the grid').getAttribute('aria-pressed');
  await stage.press('g');
  await expect(toolButton(dialog, 'Show the grid')).toHaveAttribute('aria-pressed', String(gridOn !== 'true'));
  await expect(grid).toBeVisible({ visible: gridOn !== 'true' });
  await stage.press('g');
  await expect(toolButton(dialog, 'Show the grid')).toHaveAttribute('aria-pressed', String(gridOn === 'true'));
  const snapOn = await toolButton(dialog, 'Snap to the grid').getAttribute('aria-pressed');
  await stage.press('Shift+G');
  await expect(toolButton(dialog, 'Snap to the grid')).toHaveAttribute('aria-pressed', String(snapOn !== 'true'));
  await stage.press('Shift+G');
  await expect(toolButton(dialog, 'Snap to the grid')).toHaveAttribute('aria-pressed', String(snapOn === 'true'));

  // + and − zoom, with or without Shift (AZERTY); 0 fits the drawing to the view.
  const zoom = dialog.locator('.draw-zoom');
  const at = async (): Promise<number> => Number((await zoom.textContent())!.replace(/\D/g, ''));
  const z0 = await at();
  await typeKey(dialog, '+', true);
  await expect.poll(at).toBeGreaterThan(z0);
  await typeKey(dialog, '=');
  const z2 = await at();
  expect(z2).toBeGreaterThan(z0 * 1.4);
  await typeKey(dialog, '-');
  await expect.poll(at).toBeLessThan(z2);
  await typeKey(dialog, '−');
  await typeKey(dialog, '−');
  await typeKey(dialog, '−');
  const small = await at();
  await typeKey(dialog, '0', true);
  await expect.poll(at).not.toBe(small);
  const scroller = (await dialog.locator('.draw-scroll').boundingBox())!;
  const drawing = (await stage.boundingBox())!;
  expect(drawing.width).toBeLessThanOrEqual(scroller.width + 1);
  expect(drawing.height).toBeLessThanOrEqual(scroller.height + 1);

  // / shows the symbols, even hidden, and puts the cursor in their search, the "/" not typed.
  await dialog.getByRole('button', { name: 'Symbols', exact: true }).click();
  await expect(dialog.getByLabel('Search a symbol…')).toBeHidden();
  await stage.focus();
  await typeKey(dialog, '/', true);
  await expect(dialog.getByLabel('Search a symbol…')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Symbols', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await stage.focus();
  await stage.press('/');
  await expect(dialog.getByLabel('Search a symbol…')).toBeFocused();
  await expect(dialog.getByLabel('Search a symbol…')).toHaveValue('npn');

  // DRAW-031: an electrical schematic: the netlist and the bill of materials in the palette.
  await stage.focus();
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Commands' });
  await palette.getByRole('combobox').fill('netlist');
  await expect(palette.getByRole('option')).toHaveCount(1);
  await expect(palette.getByRole('option').locator('.palette-name')).toHaveText('Netlist (SPICE)');
  await palette.getByRole('combobox').fill('bill of materials');
  await expect(palette.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  if (process.env.SCREENSHOTS) await page.screenshot({ path: 'test-results/draw-shortcuts.png' });
  expect(errors).toEqual([]);
});

test('keys typed in a text, a field or the symbol search are text, not commands (DRAW-030)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openEditor(page);
  const stage = dialog.locator('svg.draw-stage');
  // The symbol search.
  await dialog.getByLabel('Search a symbol…').fill('');
  await dialog.getByLabel('Search a symbol…').pressSequentially('wire');
  expect(await toolOf(dialog)).toBe('select');
  await expect(dialog.getByLabel('Search a symbol…')).toHaveValue('wire');
  // A field of the properties.
  await dialog.getByLabel('Search a symbol…').fill('resistor');
  await dialog.getByRole('listitem', { name: 'Resistor', exact: true }).click();
  await dialog.getByLabel('Value').fill('');
  await dialog.getByLabel('Value').pressSequentially('hello');
  expect(await toolOf(dialog)).toBe('select');
  await expect(dialog.getByLabel('Value')).toHaveValue('hello');
  // The text typed in place.
  await stage.press('t');
  const box = (await stage.boundingBox())!;
  await page.mouse.click(box.x + 60, box.y + 60);
  const editor = dialog.locator('.draw-text-editor');
  await expect(editor).toBeVisible();
  await page.keyboard.type('vlh/0+GRM');
  await expect(editor).toHaveText('vlh/0+GRM');
  expect(await toolOf(dialog)).toBe('text');
  expect(errors).toEqual([]);
});

test('Space held pans with the hand, then gives the tool back (DRAW-030)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openEditor(page);
  const stage = dialog.locator('svg.draw-stage');
  const scroller = dialog.locator('.draw-scroll');
  for (let i = 0; i < 4; i++) await stage.press('+');
  await stage.press('b');
  await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth / 2 - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight / 2 - el.clientHeight / 2;
  });
  const before = await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await page.keyboard.down('Space');
  expect(await toolOf(dialog)).toBe('hand');
  await expect(toolButton(dialog, 'Hand')).toHaveAttribute('aria-pressed', 'true');
  const view = (await scroller.boundingBox())!;
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2 - 80, view.y + view.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  const after = await scroller.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  expect(after[0]).toBeGreaterThan(before[0]! + 40);
  expect(after[1]).toBeGreaterThan(before[1]! + 30);
  // Nothing drawn.
  await expect(dialog.locator('.draw-objects button')).toHaveCount(0);
  await page.keyboard.up('Space');
  expect(await toolOf(dialog)).toBe('rect');
  await expect(toolButton(dialog, 'Rectangle')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('the command palette lists every command of the editor with its key, and runs it (DRAW-031)', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openEditor(page);
  const palette = page.getByRole('dialog', { name: 'Commands' });
  const open = async (query: string): Promise<Locator> => {
    await page.keyboard.press('Control+Shift+P');
    await expect(palette).toBeVisible();
    await palette.getByRole('combobox').fill(query);
    return palette.getByRole('option');
  };
  /** The keys shown beside a command of the palette. */
  const keysOf = (name: string): Locator => palette.getByRole('option').filter({ has: page.locator('.palette-name', { hasText: new RegExp(`^${name}$`) }) }).locator('kbd');
  const options = await open('');
  const all = await options.locator('.palette-name').allTextContents();
  for (const name of [
    'Select and move', 'Lasso', 'Hand', 'Freehand', 'Highlight', 'Eraser', 'Rectangle', 'Ellipse', 'Line', 'Arrow', 'Text', 'Wire',
    'Rotate clockwise', 'Rotate counter-clockwise', 'Mirror left to right', 'Mirror top to bottom', 'Bring to front', 'Send to back',
    'Show the grid', 'Snap to the grid', 'Zoom in', 'Zoom out', 'Fit to the view', 'Search the symbols',
    'Download SVG', 'Download PNG', 'Download PDF', 'Download the ink (InkML)', 'Fit to the content',
  ]) expect(all.some((n) => n.endsWith(name)), name).toBe(true);
  await expect(keysOf('Rotate counter-clockwise')).toHaveText(['Shift+R']);
  await expect(keysOf('Show the grid')).toHaveText(['G']);
  await expect(keysOf('Snap to the grid')).toHaveText(['Shift+G']);
  await expect(keysOf('Lasso')).toHaveText(['L']);
  await expect(keysOf('Hand')).toHaveText(['H', 'Space']);
  await expect(keysOf('Highlight')).toHaveText(['Shift+P']);
  await expect(keysOf('Bring to front')).toHaveText(['Ctrl+]']);
  await expect(keysOf('Fit to the view')).toHaveText(['0']);
  await expect(keysOf('Search the symbols')).toHaveText(['/']);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // Run from the palette: the grid switched, the hand chosen.
  const gridOn = await toolButton(dialog, 'Show the grid').getAttribute('aria-pressed');
  await open('show the grid');
  await palette.getByRole('combobox').press('Enter');
  await expect(palette).toBeHidden();
  await expect(toolButton(dialog, 'Show the grid')).toHaveAttribute('aria-pressed', String(gridOn !== 'true'));
  await open('hand');
  await palette.getByRole('combobox').press('Enter');
  expect(await toolOf(dialog)).toBe('hand');
  expect(errors).toEqual([]);
});

test('in a sketch, the keys work and the palette lists the tools kept behind "More tools" too (DRAW-030, DRAW-031)', async ({ page }) => {
  const errors = await openApp(page);
  const ink = '<ink xmlns="http://www.w3.org/2003/InkML"><trace>40 40, 80 60, 120 40</trace></ink>';
  await openFile(page, 'sketch.inkml', ink, 'application/inkml+xml');
  await page.getByRole('button', { name: 'Edit the drawing' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  const bar = dialog.getByRole('toolbar', { name: 'Sketch tools' });
  await expect(bar).toBeVisible();
  await expect(toolbar(dialog)).toBeHidden();
  const stage = dialog.locator('svg.draw-stage');
  await stage.press('l');
  await expect(bar.getByRole('button', { name: 'Lasso', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await stage.press('p');
  await expect(bar.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // The sketch bar's tooltips name their keys.
  for (const [name, key] of [['Pen', 'P'], ['Eraser', 'E'], ['Lasso', 'L'], ['Hand', 'H, Space'], ['Zoom in', '+'], ['Zoom out', '−'], ['Fit to the view', '0']] as const)
    expect(await bar.getByRole('button', { name, exact: true }).getAttribute('title')).toMatch(new RegExp(`\\(${key.replace(/[+]/g, '\\+')}\\)$`));
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Commands' });
  await palette.getByRole('combobox').fill('rotate counter');
  await expect(palette.getByRole('option').first()).toContainText('Rotate counter-clockwise');
  await expect(palette.getByRole('option').first().locator('kbd')).toHaveText(['Shift+R']);
  // What the rows hide themselves stays out: no netlist without an electrical symbol.
  await palette.getByRole('combobox').fill('Netlist');
  await expect(palette.getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
