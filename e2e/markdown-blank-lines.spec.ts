import { expect, test } from '@playwright/test';
import { openApp, openFile, saveAs } from './helpers';

// MD-031: the blank lines at the end of a note are empty paragraphs in the visual editor, and stay in the file.

const NOTE = '---\ntitle: Note\n---\n\nHello\n\n\nWorld\n\n\n\n';

test('shows the extra blank lines of a note as empty paragraphs and writes them back (MD-031)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'note.md', NOTE, 'text/markdown');
  const paragraphs = page.locator('.doc-page p');
  await expect(paragraphs).toHaveCount(6);
  await expect(paragraphs.nth(0)).toHaveText('Hello');
  await expect(paragraphs.nth(1)).toHaveText('');
  await expect(paragraphs.nth(2)).toHaveText('World');
  expect((await saveAs(page, 'Markdown (.md)')).data.toString()).toBe(NOTE);
  // Two more empty paragraphs typed at the end are two more blank lines.
  await paragraphs.nth(5).click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect((await saveAs(page, 'Markdown (.md)')).data.toString()).toBe(NOTE + '\n\n');
  expect(errors).toEqual([]);
});
