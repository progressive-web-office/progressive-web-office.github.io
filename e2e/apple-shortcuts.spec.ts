import { expect, test, type Page } from '@playwright/test';
import { openApp, openFile } from './helpers';

// UI-025: on an Apple platform the shortcuts are shown with ⌘, ⌥ and ⇧, as they are bound.

async function openNote(page: Page): Promise<string[]> {
  const errors = await openApp(page);
  await openFile(page, 'keys.md', '# Keys\n\nSome text here.\n', 'text/markdown');
  await expect(page.locator('.ProseMirror')).toBeVisible();
  return errors;
}

test.describe('on a Mac', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }));
  });

  test('shows the shortcuts of tooltips, menus and the palette with ⌘, and ⌘ runs them (UI-025)', async ({ page }) => {
    const errors = await openNote(page);
    const find = page.getByRole('button', { name: 'Find and replace' });
    await expect(find).toHaveAttribute('title', 'Find and replace (⌘F, ⌘H)');
    await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('title', 'Bold (⌘B)');
    // The context menu.
    await page.locator('.doc-page p').first().click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Document menu' });
    await expect(menu.getByRole('menuitem', { name: 'Paste' }).locator('.context-menu-shortcut')).toHaveText('⌘V');
    await page.keyboard.press('Escape');
    // The palette, opened with ⇧⌘P, lists the shortcuts of the buttons as shown.
    await page.locator('.doc-page p').first().click();
    await page.keyboard.press('Meta+Shift+P');
    const commands = page.getByRole('combobox', { name: 'Commands' });
    await commands.fill('find and replace');
    await expect(page.getByRole('option', { name: /Find and replace/ }).first().locator('kbd').first()).toHaveText('⌘F');
    await page.keyboard.press('Escape');
    // ⌘F is the key the label names.
    await page.locator('.doc-page p').first().click();
    await page.keyboard.press('Meta+f');
    await expect(page.getByRole('searchbox', { name: 'Find', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  });
});

test('keeps Ctrl+ elsewhere (UI-025)', async ({ page }) => {
  const errors = await openNote(page);
  await expect(page.getByRole('button', { name: 'Find and replace' })).toHaveAttribute('title', 'Find and replace (Ctrl+F, Ctrl+H)');
  await page.locator('.doc-page p').first().click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Document menu' }).getByRole('menuitem', { name: 'Paste' }).locator('.context-menu-shortcut')).toHaveText('Ctrl+V');
  expect(errors).toEqual([]);
});
