import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

// MATH-001: Escape gives up the equation, even while the math field has the keyboard.
test('closes the equation dialog with Escape from the math field, and leaves the document as it was (MATH-001)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.getByRole('button', { name: 'Insert equation' }).click();
  const dialog = page.locator('dialog.equation-dialog');
  await expect(dialog).toBeVisible();
  const field = page.locator('math-field');
  await field.click();
  await page.keyboard.type('x+1');
  await expect(page.getByLabel('LaTeX source')).toHaveValue('x+1');
  // In LaTeX mode (after a backslash), Escape first leaves that mode, as MathLive does.
  await page.keyboard.type('\\');
  await expect.poll(() => field.evaluate((f) => (f as HTMLElement & { mode: string }).mode)).toBe('latex');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect.poll(() => field.evaluate((f) => (f as HTMLElement & { mode: string }).mode)).not.toBe('latex');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.doc-page span.math')).toHaveCount(0);
  expect(errors).toEqual([]);
});
