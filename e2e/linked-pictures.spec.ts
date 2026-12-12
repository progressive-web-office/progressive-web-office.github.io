import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answer, fakeFolder, openApp, openFile, openLocalFolder } from './helpers';

// IMG-010, EMBED-018: a picture of a note removed from it, and an edited picture linked to a file of the folder.

const PNG = readFileSync('tests/fixtures/images/plain.png').toString('base64');
/** A file of the fake folder: its text, or the width and height of a PNG. */
const stored = (page: Page, path: string) =>
  page.evaluate((p) => {
    const v = (window as unknown as { __folder: Map<string, string | Uint8Array> }).__folder.get(p);
    if (typeof v !== 'object') return v;
    const d = new DataView(v.buffer, v.byteOffset);
    return [d.getUint32(16), d.getUint32(20)];
  }, path);

test('removes a picture from a note, without a file to delete (IMG-010)', async ({ page }) => {
  const errors = await openApp(page);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 20;
    c.height = 10;
    return c.toDataURL('image/png');
  });
  await openFile(page, 'pic.md', `Before ![Gone](${png}) after.\n`);
  const img = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'Gone' });
  await img.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Delete the file…' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Remove from the note' }).click();
  await expect(img).toHaveCount(0);
  await expect(page.locator('.doc-page p').first()).toHaveText(/^Before\s+after\.$/);
  // Undone like any change.
  await page.locator('.doc-page p').first().click();
  await page.keyboard.press('Control+z');
  await expect(img).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('an edited picture of a folder replaces its file, or is saved as a copy next to the note (EMBED-018)', async ({ page }) => {
  await fakeFolder(page, { 'notes/a.md': '![P](../img/photo.png)\n', 'notes/b.md': 'Also ![](../img/photo.png)\n' }, { 'img/photo.png': PNG });
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'notes', exact: true }).click();
  await panel.getByRole('button', { name: 'a.md' }).click();
  const img = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'P' });
  const natural = () => img.evaluate((el: HTMLImageElement) => (el.complete ? [el.naturalWidth, el.naturalHeight] : [0, 0]));
  await expect.poll(natural).toEqual([32, 16]);
  const turn = async (): Promise<void> => {
    await img.click({ button: 'right' });
    // EMBED-025: a plain folder does not make the links to a file follow it: no renaming from the picture.
    await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Rename or move the file…' })).toHaveCount(0);
    await page.getByRole('menu').getByRole('menuitem', { name: 'Edit the picture…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit the picture' });
    await dialog.getByRole('button', { name: 'Turn right' }).click();
    await dialog.getByRole('button', { name: 'Apply' }).click();
  };

  // Replaced: the file has the new picture, the notes keep their links.
  await turn();
  const choice = page.getByRole('dialog', { name: /“photo\.png”/ });
  await expect(choice.getByLabel('Replace the file (used by 2 notes)')).toBeChecked();
  await answer(page);
  await expect.poll(natural).toEqual([16, 32]);
  await expect.poll(() => stored(page, 'img/photo.png')).toEqual([16, 32]);

  // A copy next to the note, linked from this note only.
  await turn();
  await page.getByRole('dialog', { name: /“photo\.png”/ }).getByLabel('Save a copy next to the note').check();
  await answer(page);
  await expect.poll(() => stored(page, 'notes/photo (2).png')).toEqual([32, 16]);
  expect(await stored(page, 'img/photo.png')).toEqual([16, 32]);
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => stored(page, 'notes/a.md')).toBe('![P](photo%20(2).png)\n');
  expect(await stored(page, 'notes/b.md')).toBe('Also ![](../img/photo.png)\n');
});

test('on request, the graph of a plain folder shows the files the notes use, each linked to its notes, and opens them (EMBED-019)', async ({ page }) => {
  const errors = await openApp(page);
  await fakeFolder(
    page,
    {
      'Home.md': '# Home\n\n![A photo](assets/photo.png) and ![[diagram.png]], see [[Other]] and ![[gone.png]].\n',
      'Other.md': '# Other\n\n![[photo.png]]\n',
    },
    { 'assets/photo.png': PNG, 'diagram.png': PNG, 'unused.png': PNG },
  );
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  const graph = page.getByRole('dialog', { name: 'Graph of the notes' });
  const status = graph.getByRole('status').first();
  const table = graph.getByRole('table', { name: 'Links between the notes' });
  // Off by default: the notes only, the embeds of files as notes not written yet, as before.
  await expect(status).toHaveText('Notes: 2 · links: 1 · links to notes not written yet: 3', { timeout: 30_000 });
  const shown = graph.getByLabel('Inserted files');
  await expect(shown).not.toBeChecked();

  await shown.check();
  // The files used, named with their extension and marked as files; the one no note uses is left out.
  await expect(status).toHaveText('Notes: 4 · links: 4 · links to notes not written yet: 1', { timeout: 30_000 });
  await expect(table.getByRole('rowheader')).toHaveText(['Home', 'Other', 'photo.png', 'diagram.png', 'gone.png (not written yet)']);
  const photo = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'photo.png' }) });
  await expect(photo).toContainText('File');
  await expect(photo.getByRole('cell').nth(1)).toHaveText('Home, Other');
  await expect(table.getByRole('rowheader', { name: 'unused.png' })).toHaveCount(0);

  // A file opens as from the explorer.
  await photo.getByRole('rowheader').getByRole('button').click();
  await expect(graph).toBeHidden();
  await expect.poll(() => page.locator('.picture-view img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(32);

  // The choice is kept for the folder.
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  await expect(graph.getByLabel('Inserted files')).toBeChecked();
  await expect(table.getByRole('rowheader', { name: 'photo.png' })).toBeVisible({ timeout: 30_000 });
  await graph.getByLabel('Inserted files').uncheck();
  await expect(status).toHaveText('Notes: 2 · links: 1 · links to notes not written yet: 3', { timeout: 30_000 });
  expect(errors).toEqual([]);
});

/** A rectangle drawn in the drawing editor, from one point of the drawing to another. */
async function rectangle(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Drawing' });
  await dialog.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const stage = dialog.locator('svg.draw-stage');
  const box = (await stage.boundingBox())!;
  const [, , w, h] = ((await stage.getAttribute('viewBox')) ?? '').split(' ').map(Number) as [number, number, number, number];
  const at = ([x, y]: [number, number]): [number, number] => [box.x + (x * box.width) / w, box.y + (y * box.height) / h];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 4 });
  await page.mouse.up();
}

test('a new drawing or painting of a note is a file next to it, linked from the note (EMBED-023)', async ({ page }) => {
  const errors = await openApp(page);
  await fakeFolder(page, { 'notes/a.md': '# A\n\nText.\n', 'notes/drawing.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'notes', exact: true }).click();
  await panel.getByRole('button', { name: 'a.md' }).click();
  await page.locator('.doc-page p').last().click();
  await page.keyboard.press('End');

  // A drawing: "drawing.svg" is taken, the next free name is used.
  await page.getByRole('button', { name: 'Drawing or schematic…' }).first().click();
  await rectangle(page, [40, 40], [140, 100]);
  await page.getByRole('dialog', { name: 'Drawing' }).getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => stored(page, 'notes/drawing (2).svg')).toContain('<metadata id="pwo-drawing">');
  await expect(panel.getByRole('button', { name: 'drawing (2).svg' })).toBeVisible();

  // A painting: a PNG file next to the note.
  await page.getByRole('button', { name: 'Painting (new picture)…' }).first().click();
  const painting = page.getByRole('dialog', { name: 'Painting' });
  const box = (await painting.locator('canvas.paint-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 4 });
  await page.mouse.up();
  await painting.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => stored(page, 'notes/painting.png')).toEqual(expect.any(Array));

  // The note links to them, it does not hold them.
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => stored(page, 'notes/a.md')).toMatch(/!\[\]\(drawing%20\(2\)\.svg\).*!\[\]\(painting\.png\)/s);
  expect(await stored(page, 'notes/a.md')).not.toContain('data:');
  expect(errors).toEqual([]);
});

test('a drawing of a note redrawn replaces its file, or is saved as a copy next to the note (EMBED-018)', async ({ page }) => {
  const errors = await openApp(page);
  await fakeFolder(page, {
    'Galerie/Dessin.md': '![Croquis](croquis.svg)\n',
    'Galerie/croquis.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><circle cx="50" cy="50" r="30" fill="#ff0000"/></svg>',
  });
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Galerie', exact: true }).click();
  await panel.getByRole('button', { name: 'Dessin.md' }).click();
  const img = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'Croquis' });
  const redraw = async (): Promise<void> => {
    await img.click({ button: 'right' });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Edit the drawing' }).click();
    await expect(page.getByRole('dialog', { name: 'Drawing' }).locator('.draw-objects button', { hasText: 'Ellipse' })).toHaveCount(1);
    await rectangle(page, [100, 20], [180, 100]);
    await page.getByRole('dialog', { name: 'Drawing' }).getByRole('button', { name: 'Done' }).click();
  };

  // Replaced: the file is the new drawing, the link stays.
  await redraw();
  const choice = page.getByRole('dialog', { name: /“croquis\.svg”/ });
  await expect(choice.getByLabel('Replace the file (used by 1 note)')).toBeChecked();
  await answer(page);
  await expect.poll(() => stored(page, 'Galerie/croquis.svg')).toContain('<metadata id="pwo-drawing">');
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => stored(page, 'Galerie/Dessin.md')).toBe('![Croquis](croquis.svg)\n');

  // A copy next to the note, the note linked to it.
  await redraw();
  await page.getByRole('dialog', { name: /“croquis\.svg”/ }).getByLabel('Save a copy next to the note').check();
  await answer(page);
  await expect.poll(() => stored(page, 'Galerie/croquis (2).svg')).toContain('<metadata id="pwo-drawing">');
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => stored(page, 'Galerie/Dessin.md')).toBe('![Croquis](croquis%20(2).svg)\n');
  expect(errors).toEqual([]);
});
