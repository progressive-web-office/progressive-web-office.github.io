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

// MATH-001: Enter answers the equation dialog, from the math field or the LaTeX source.
test('inserts the equation with Enter from the math field or the LaTeX source (MATH-001)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.getByRole('button', { name: 'Insert equation' }).click();
  const dialog = page.locator('dialog.equation-dialog');
  const field = page.locator('math-field');
  await field.click();
  await page.keyboard.type('x+1');
  // In LaTeX mode, Enter is MathLive's own (it accepts the LaTeX); the next one answers.
  await page.keyboard.type('\\alpha');
  await expect.poll(() => field.evaluate((f) => (f as HTMLElement & { mode: string }).mode)).toBe('latex');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.doc-page span.math')).toHaveAttribute('data-latex', 'x+1\\alpha');

  // From the LaTeX source.
  await page.getByRole('button', { name: 'Insert equation' }).click();
  await page.getByLabel('LaTeX source').fill('y^2');
  await page.getByLabel('LaTeX source').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.doc-page span.math')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('operates and dismisses the math-field menu without closing the equation editor (MATH-008)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.getByRole('button', { name: 'Insert equation' }).click();
  const dialog = page.locator('dialog.equation-dialog');
  const field = dialog.locator('math-field');
  const menuToggle = field.locator('[part=menu-toggle]');
  await field.click();
  await page.keyboard.type('x+1');
  await menuToggle.click();
  await expect(field.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(field.getByRole('menu')).toHaveCount(0);

  await menuToggle.click();
  await field.getByRole('menuitem', { name: /Select All/i }).hover();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(field.getByRole('menu')).toHaveCount(0);
  await page.keyboard.type('y');
  await expect(page.getByLabel('LaTeX source')).toHaveValue('y');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});
