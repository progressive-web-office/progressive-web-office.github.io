import { expect, test } from '@playwright/test';
import { openApp, openFile, saveAs } from './helpers';

// MD-029: a note changed in the visual editor keeps the lines of the paragraphs not changed.

const NOTE = `# Plan

The first line
of a paragraph broken by hand.

- an item
  on two lines

Another paragraph.
`;

test('keeps the line breaks of the paragraphs not changed in the editor (MD-029)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'plan.md', NOTE, 'text/markdown');
  const last = page.locator('.doc-page p', { hasText: 'Another paragraph.' });
  await last.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Changed.');
  // A new empty paragraph after it: no `<br>` in the file.
  await page.keyboard.press('Enter');
  const md = (await saveAs(page, 'Markdown (.md)')).data.toString();
  expect(md).toContain('The first line\nof a paragraph broken by hand.\n\n- an item\n  on two lines\n\nAnother paragraph. Changed.\n');
  expect(md).not.toContain('<br>');
  expect(errors).toEqual([]);
});
