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
