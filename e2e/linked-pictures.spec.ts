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
