import { expect, test } from '@playwright/test';
import { dismiss, answer, fakeFolder, openLocalFolder } from './helpers';

// EMBED-013: the questions are asked in the page, never with the browser's dialogs.
test('asks in the page from the keyboard: Enter answers, Escape gives up, a file name selected without its extension (EMBED-013)', async ({ page }) => {
  let browserDialogs = 0;
  page.on('dialog', (d) => {
    browserDialogs++;
    void d.dismiss();
  });
  await fakeFolder(page, { 'notes/a.md': '# A\n', 'notes/Report.final.md': '# R\n' });
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  const files = () => page.evaluate(() => [...(window as unknown as { __folder: Map<string, string> }).__folder.keys()].sort());
  await panel.getByRole('button', { name: 'notes', exact: true }).click();
  await panel.getByRole('button', { name: 'Report.final.md', exact: true }).click();

  // Renamed: the name is selected without its extension, so typing replaces it.
  await panel.getByRole('button', { name: 'Rename (F2)' }).click();
  const ask = page.getByRole('dialog', { name: 'Name:' });
  await expect(ask).toBeVisible();
  await expect(ask.getByRole('textbox', { name: 'Name:' })).toBeFocused();
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await expect(ask).toHaveCount(0);
  await expect.poll(files).toEqual(['notes/Plan.md', 'notes/a.md']);

  // Escape gives up: nothing deleted, and the keys go no further than the question.
  await panel.getByRole('button', { name: 'Delete (Del)' }).click();
  const sure = page.getByRole('dialog', { name: /Delete/ });
  await expect(sure).toBeVisible();
  await expect(sure.getByRole('button', { name: 'OK' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sure).toHaveCount(0);
  await expect(panel).toBeVisible();
  expect(await files()).toEqual(['notes/Plan.md', 'notes/a.md']);

  // Enter accepts.
  await panel.getByRole('button', { name: 'Delete (Del)' }).click();
  await expect(sure).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(files).toEqual(['notes/a.md']);
  expect(browserDialogs).toBe(0);
});

// EMBED-013: opening another note with unsaved changes asks in the page; giving up keeps them.
test('asks in the page before another note replaces unsaved changes (EMBED-013)', async ({ page }) => {
  let browserDialogs = 0;
  page.on('dialog', (d) => {
    browserDialogs++;
    void d.accept();
  });
  await fakeFolder(page, { 'Soil.md': '# Soil\n\nLoam.\n', 'Seeds.md': '# Seeds\n\nSown.\n' });
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  const tree = panel.getByRole('navigation', { name: 'Documents of the folder' });
  await tree.getByRole('button', { name: 'Soil.md', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Document' });
  await expect(page.locator('.doc-page h1')).toHaveText('Soil');
  await editor.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Kept.');

  // Given up: the note and its unsaved text stay.
  await tree.getByRole('button', { name: 'Seeds.md', exact: true }).click();
  expect(await dismiss(page)).toBe('Discard unsaved changes?');
  await expect(page.locator('.doc-page h1')).toHaveText('Soil');
  await expect(editor).toContainText('Loam. Kept.');

  // Accepted: the other note opens.
  await tree.getByRole('button', { name: 'Seeds.md', exact: true }).click();
  expect(await answer(page)).toBe('Discard unsaved changes?');
  await expect(page.locator('.doc-page h1')).toHaveText('Seeds');
  expect(browserDialogs).toBe(0);
});
