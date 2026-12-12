import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

// MATH-001: the virtual keyboard asked for with ⌨ shows at once, with no
// sliding in that waits for the next frame (some web views never showed it).
test('shows the virtual keyboard of the equation dialog at once, without sliding in (MATH-001)', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: 'New document' }).click();
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.getByRole('button', { name: 'Insert equation' }).click();
  const field = page.locator('math-field');
  await field.click();
  // Every class the keyboard takes, from the moment it is built.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { keyboardClasses: string[] }).keyboardClasses = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.type === 'attributes' ? (r.target as Element) : undefined;
        if (el?.classList.contains('ML__keyboard')) seen.push(el.className);
        for (const n of r.type === 'childList' ? Array.from(r.addedNodes) : []) if (n instanceof Element && n.classList.contains('ML__keyboard')) seen.push(n.className);
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await field.locator('[part=virtual-keyboard-toggle]').click();
  await expect(page.locator('.ML__keyboard.is-visible .MLK__keycap').first()).toBeVisible();
  const classes = await page.evaluate(() => (window as unknown as { keyboardClasses: string[] }).keyboardClasses);
  expect(classes.some((c) => /\bis-visible\b/.test(c))).toBe(true);
  expect(classes.filter((c) => /\banimate\b/.test(c))).toEqual([]);
  // A key typed on it reaches the field (its label also shows its shifted variant).
  await page.locator('.ML__keyboard.is-visible .MLK__layer.is-visible .MLK__keycap', { hasText: /^xy$/ }).first().click();
  await expect(page.getByLabel('LaTeX source')).toHaveValue('x');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(page.locator('.ML__keyboard.is-visible')).toHaveCount(0);
  expect(errors).toEqual([]);
});
