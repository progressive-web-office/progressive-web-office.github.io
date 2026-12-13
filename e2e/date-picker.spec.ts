import { expect, test } from '@playwright/test';
import { openApp, openFile, saveAs } from './helpers';

// NOTE-012: a month calendar in the language of the interface for the date fields.

test.use({ viewport: { width: 1280, height: 900 } });

test('chooses a date in the month calendar with the mouse and with the keyboard (NOTE-012)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'plan.md', '---\ndue: 2026-10-15\n---\n\nText.\n', 'text/markdown');
  const due = page.getByRole('region', { name: 'Properties' }).getByLabel('due', { exact: true });
  // A click shows the month of the date, the date chosen marked.
  await due.click();
  const picker = page.getByRole('dialog', { name: 'Choose a date' });
  await expect(picker).toBeVisible();
  await expect(picker.locator('.date-picker-title')).toHaveText('October 2026');
  await expect(picker.locator('[aria-pressed="true"]')).toHaveText('15');
  await expect(due).toBeFocused();
  // The next month, then a day.
  await picker.getByRole('button', { name: 'Next month' }).click();
  await expect(picker.locator('.date-picker-title')).toHaveText('November 2026');
  await picker.getByRole('button', { name: 'Friday, November 20, 2026' }).click();
  await expect(picker).toHaveCount(0);
  await expect(due).toHaveValue('2026-11-20');
  // Alt+↓: the calendar with the focus on the day; a week later, the month before, Enter.
  await due.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(picker.getByRole('button', { name: 'Friday, November 20, 2026' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('PageUp');
  await expect(picker.getByRole('button', { name: 'Tuesday, October 27, 2026' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(due).toHaveValue('2026-10-27');
  await expect(due).toBeFocused();
  // Escape closes it, and the field is still typed in.
  await page.keyboard.press('Alt+ArrowDown');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(due).toBeFocused();
  const md = (await saveAs(page, 'Markdown (.md)')).data.toString();
  expect(md).toContain('due: 2026-10-27\n');
  expect(errors).toEqual([]);
});
