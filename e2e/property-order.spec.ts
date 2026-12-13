import { expect, test, type Locator, type Page } from '@playwright/test';
import { openApp, openFile, saveAs } from './helpers';

// NOTE-011: the properties of a note reordered by dragging their name, or with Alt+↑ and Alt+↓.

test.use({ viewport: { width: 1280, height: 900 } });

const NOTE = '---\ntitle: Plan\ntags:\n  - work\ndue: 2026-10-15\nrating: 4\n---\n\nText.\n';

const names = (card: Locator): Promise<string[]> => card.locator('.note-property-key').evaluateAll((els) => els.map((e) => e.lastChild?.textContent?.trim() ?? ''));

async function drag(page: Page, from: Locator, to: Locator, below: boolean): Promise<void> {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + a.height / 2 + 8, { steps: 3 });
  await page.mouse.move(b.x + 20, b.y + (below ? b.height * 0.8 : b.height * 0.2), { steps: 6 });
  await page.mouse.up();
}

test('reorders the properties by dragging a name and with Alt+arrows, and writes them in that order (NOTE-011)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'plan.md', NOTE, 'text/markdown');
  const card = page.getByRole('region', { name: 'Properties' });
  const key = (name: string): Locator => card.locator('.note-property-key', { hasText: new RegExp(`^\\S*\\s*${name}$`) });
  await expect.poll(() => names(card)).toEqual(['title', 'tags', 'due', 'rating']);
  // `rating` dragged above `title`, the document property among the others.
  await drag(page, key('rating'), key('title'), false);
  await expect.poll(() => names(card)).toEqual(['rating', 'title', 'tags', 'due']);
  // Alt+↓ in the field of `title` moves it after `tags`; the field keeps the focus.
  await card.getByLabel('title', { exact: true }).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(() => names(card)).toEqual(['rating', 'tags', 'title', 'due']);
  await expect(card.getByLabel('title', { exact: true })).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => names(card)).toEqual(['title', 'rating', 'tags', 'due']);
  // A drag below `due`, the last one.
  await drag(page, key('rating'), key('due'), true);
  await expect.poll(() => names(card)).toEqual(['title', 'tags', 'due', 'rating']);
  await drag(page, key('due'), key('title'), false);
  const md = (await saveAs(page, 'Markdown (.md)')).data.toString();
  expect(md).toBe('---\ndue: 2026-10-15\ntitle: Plan\ntags:\n  - work\nrating: 4\n---\n\nText.\n');
  expect(errors).toEqual([]);
});
