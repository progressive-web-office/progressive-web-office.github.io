import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('MODULE-001 / MODULE-002 / MODULE-005 open the notebook from PWO and recover saved Markdown after reloading', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Ardoisix (experimental)', exact: true }).click();
  await expect(page).toHaveURL(/\?module=ardoisix$/);
  await expect(page.getByText('Expérimental', {exact:true})).toBeVisible();
  await expect(page.getByLabel('Non chiffré',{exact:true})).toBeChecked();
  await page.getByLabel('Nom du coffre').fill('Projet synthétique');
  await page.getByLabel('Chiffré',{exact:true}).check();
  await expect(page.getByText(/vos notes chiffrées seront irrécupérables/)).toBeVisible();
  const login = page.getByRole('textbox', { name: 'Identifiant du coffre' });
  await expect(login).toHaveAttribute('autocomplete', 'username');
  const username = await login.inputValue();
  expect(username).toMatch(/^Projet synthétique \([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\)$/);
  await page.getByLabel('Mot de passe', {exact:true}).fill('Test carnet synthétique');
  await page.getByLabel('Confirmer le mot de passe').fill('Test carnet synthétique');
  await page.getByRole('button', {name:'Créer le carnet'}).click();
  await page.getByLabel('Nom de la nouvelle note').fill('Essai navigateur');
  await page.getByRole('button', {name:'Créer la note'}).click();
  await page.getByLabel('Texte Markdown').fill('Parcours synthétique PWO');
  await page.getByRole('button', {name:'Enregistrer', exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Note enregistrée.');
  await page.reload();
  await expect(login).toHaveValue(username);
  await page.getByLabel('Mot de passe', {exact:true}).fill('Test carnet synthétique');
  await page.getByRole('button', {name:'Ouvrir le carnet'}).click();
  await page.getByRole('button', {name:'Choisir une note'}).click();
  await page.getByRole('option', {name:'Essai navigateur'}).click();
  await expect(page.getByLabel('Texte Markdown')).toHaveValue('Parcours synthétique PWO');
  await page.getByRole('link',{name:'Accueil PWO'}).click();
  await expect(page.getByRole('button',{name:'Ardoisix (experimental)',exact:true})).toBeVisible();
});

test('MODULE-001 a direct notebook link respects exam mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pwo.exam', JSON.stringify({
    since: Date.now(), title: 'Notebook access', salt: 'AA==', hash: 'AA==', log: [],
  })));
  await page.goto('./?module=ardoisix');
  await expect(page.getByRole('region', {name:'Exam mode'})).toBeVisible();
  await expect(page.getByRole('button', {name:'Ardoisix (experimental)',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Créer le carnet'})).toHaveCount(0);
});

test('MODULE-003 runs a selected base definition against the open vault in the production bundle', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre').fill('Terrain');
  await page.getByRole('button', {name:'Créer le carnet'}).click();
  await page.getByLabel('Nom de la nouvelle note').fill('Roche');
  await page.getByRole('button', {name:'Créer la note'}).click();
  await page.getByRole('textbox', {name:'Texte Markdown'}).fill('---\ntags: [terrain]\n---\n');
  await page.getByRole('button', {name:'Enregistrer',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Note enregistrée.');
  await page.getByRole('button', {name:'Ouvrir une vue .base'}).click({timeout:4000});
  const dialog = page.getByRole('dialog',{name:'Vue .base'});
  const definition = 'filters:\n  and:\n    - file.hasTag("terrain")\nviews:\n  - type: table\n    name: Terrain\n';
  await dialog.getByLabel('Fichier .base').setInputFiles({name:'terrain.base',mimeType:'text/plain',buffer:Buffer.from(definition)});
  await dialog.getByRole('button', {name:'Roche.md'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('tab',{name:'Roche',selected:true})).toBeVisible();
});

test('MODULE-004 reopens the native return and exports the unchanged encrypted file', async ({ page }) => {
  await page.goto('./?module=ardoisix');
  await page.getByText('Importer un coffre chiffré (.kdbx)', { exact: true }).click({ timeout: 5000 });
  const form = page.getByRole('form', { name: 'Importer un coffre chiffré' });
  const fixture = 'node_modules/@progressive-web-office/ardoisix-web/tests/fixtures/native-return.kdbx';
  await form.getByLabel('Fichier .kdbx').setInputFiles(fixture);
  await form.getByLabel('Mot de passe du fichier').fill('Ardoisix test 2026');
  await form.getByRole('button', { name: 'Importer une copie' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Lune', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Texte Markdown' })).toHaveValue(/Marqueur synthétique natif\./);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter le coffre chiffré' }).click();
  const file = await (await downloaded).path();
  expect(await readFile(file!)).toEqual(await readFile(fixture));
});
