import { expect, test } from '@playwright/test';
import { fakeFolder, openApp, openLocalFolder, saveAs } from './helpers';

test('NOTE-010: choose an indexed property value and link in the note', async ({ page }) => {
  await fakeFolder(page, {
    'Draft.md': '---\nplace: Here\nowner: Nobody\n---\nBody.',
    'Atlas.md': '---\nplace: Coastal\n---\n',
  });
  const errors = await openApp(page);
  await openLocalFolder(page);
  await page.getByRole('button', {name:'Draft.md',exact:true}).click();
  const field = page.getByRole('combobox', {name:'place',exact:true});
  await field.fill('coa');
  await expect(page.getByRole('option', {name:'Coastal'})).toBeVisible();
  await field.press('Tab');
  await expect(field).toHaveValue('Coastal');
  const owner = page.getByRole('combobox', {name:'owner',exact:true});
  await owner.fill('[[at');
  await page.getByRole('option', {name:'[[Atlas]]',exact:true}).click();
  await expect(page.getByRole('button', {name:'Atlas',exact:true})).toBeVisible();
  const text = (await saveAs(page,'Markdown (.md)')).data.toString();
  expect(text).toContain('[[Atlas]]');
  expect(text).toContain('place: Coastal');
  expect(errors).toEqual([]);
});

test('NOTE-010: browse property values on focus without changing YAML or repeating list items', async ({ page }) => {
  await fakeFolder(page, {
    'Plan.md': '---\nstatus: planned\ntags: [field]\nlinks: ["[[Atlas|Map]]"]\n---\nBody.',
    'Atoll.md': 'Other destination.',
    'Atlas.md': '---\nstatus: paused\ntags: [field, lab]\n---\n',
  });
  const errors = await openApp(page);
  await openLocalFolder(page);
  await page.getByRole('button', { name: 'Plan.md', exact: true }).click();
  const status = page.getByRole('combobox', { name: 'status', exact: true });
  await status.focus();
  const states = page.getByRole('listbox', { name: 'Values of “status”' });
  await expect(states.getByRole('option')).toHaveText(['paused']);
  await status.press('Tab');
  await expect(status).toHaveValue('planned');
  const tags = page.getByRole('combobox', { name: 'Add to tags' });
  await tags.click();
  const values = page.getByRole('listbox', { name: 'Values of “tags”' });
  await expect(values.getByRole('option')).toHaveText(['lab']);
  await tags.press('Escape');
  await expect(values).toHaveCount(0);
  await tags.click();
  await expect(values).toBeVisible();
  await tags.press('ArrowDown');
  await tags.press('Enter');
  await expect(page.locator('.note-chip.tag')).toHaveText(['#field×', '#lab×']);
  const links = page.getByRole('combobox', { name: 'Add to links' });
  await links.fill('[[At');
  await expect(page.getByRole('listbox', { name: 'Notes to link to' }).getByRole('option')).toHaveText(['[[Atoll]]']);
  expect(errors).toEqual([]);
});
