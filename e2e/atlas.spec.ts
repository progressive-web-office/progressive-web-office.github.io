import { expect, test, type Page } from '@playwright/test';
import { fakeFolder, openApp, openLocalFolder } from './helpers';

/** Two subjects, each in its folder, linked inside; one note filed in the wrong folder. */
const NOTES: Record<string, string> = {
  'Physique/Énergie cinétique.md': '# Énergie cinétique\n\nL’énergie cinétique d’un corps de masse m et de vitesse v vaut un demi de m v carré. Voir [[Travail]] et [[Puissance]].\n',
  'Physique/Travail.md': '# Travail d’une force\n\nLe travail d’une force constante est le produit scalaire de la force et du déplacement. Voir [[Énergie cinétique]].\n',
  // Almost the same note as « Travail », not linked from it: clearly close in meaning (ATLAS-004).
  'Physique/Rappel sur le travail.md': '# Rappel : travail d’une force\n\nLe travail d’une force constante est égal au produit scalaire de la force par le déplacement de son point d’application.\n',
  'Physique/Puissance.md': '# Puissance\n\nLa puissance est le travail fourni par unité de temps, en watts. Voir [[Travail]].\n',
  'Physique/Quantité de mouvement.md': '# Quantité de mouvement\n\nLe produit de la masse et de la vitesse se conserve lors d’un choc. Voir [[Énergie cinétique]].\n',
  'Physique/Frottements.md': '# Frottements\n\nLes frottements dissipent l’énergie mécanique en chaleur. Voir [[Travail]].\n',
  'Physique/Tarte aux pommes.md': '# Tarte aux pommes\n\nÉtaler la pâte, couper les pommes, cuire au four trente minutes. Voir [[Pâte brisée]].\n',
  'Cuisine/Pâte brisée.md': '# Pâte brisée\n\nMélanger la farine, le beurre et une pincée de sel, puis un peu d’eau. Voir [[Crème pâtissière]].\n',
  'Cuisine/Crème pâtissière.md': '# Crème pâtissière\n\nChauffer le lait, battre les jaunes avec le sucre et la farine, cuire en remuant. Voir [[Pâte brisée]].\n',
  'Cuisine/Clafoutis.md': '# Clafoutis\n\nDes cerises dans une pâte de lait, d’œufs et de farine, cuites au four. Voir [[Crème pâtissière]].\n',
  'Cuisine/Pain.md': '# Pain\n\nFarine, eau, sel et levure, pétrir puis laisser lever avant de cuire au four. Voir [[Pâte brisée]].\n',
  'Cuisine/Soupe.md': '# Soupe de légumes\n\nCouper les légumes, les cuire dans l’eau salée puis mixer. Voir [[Pain]].\n',
  'Index.md': '# Index\n\n[[Énergie cinétique]] et [[Pâte brisée]].\n',
};

/** Requests outside the application's own origin, recorded (ATLAS-009). */
function outside(page: Page): string[] {
  const out: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith('http://localhost:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) out.push(url);
  });
  return out;
}

async function openAtlas(page: Page) {
  await fakeFolder(page, NOTES);
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  return { panel, dialog: page.getByRole('dialog', { name: 'Graph of the notes' }) };
}

test('the views of the notes work without the model, from the links, tags and folders (ATLAS-002, ATLAS-005..ATLAS-009)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const requests = outside(page);
  const { dialog } = await openAtlas(page);
  await expect(dialog.getByText('Meaning of the notes: off')).toBeVisible();
  const tabs = dialog.getByRole('tablist', { name: 'Views of the notes' });
  await expect(tabs.getByRole('tab')).toHaveText(['Links', 'Map by meaning', 'Explorer', 'Space', 'Structure']);
  await expect(dialog.getByRole('status').first()).toContainText('Notes: 13', { timeout: 30_000 });

  // The map: by the links, the notes grouped, with their accessible table.
  await tabs.getByRole('tab', { name: 'Map by meaning' }).click();
  await expect(tabs.getByRole('tab', { name: 'Map by meaning' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByText('Placed and grouped by their links')).toBeVisible({ timeout: 60_000 });
  await expect(dialog.locator('sa-map')).toBeVisible();

  // The explorer: the colour by folder; the arrow keys go from tab to tab.
  await tabs.getByRole('tab', { name: 'Map by meaning' }).press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Explorer' })).toBeFocused();
  await expect(dialog.locator('sa-explorer')).toBeVisible({ timeout: 60_000 });
  await dialog.getByLabel('Colour by').selectOption('folder');
  await expect(dialog.getByLabel('Suggested links')).toBeChecked();

  // The space: by meaning only, or a message without WebGL 2.
  await tabs.getByRole('tab', { name: 'Space' }).click();
  await expect(dialog.getByText(/turn the meaning of the notes on|cannot draw in three dimensions/)).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole('button', { name: 'Explorer' }).click();
  await expect(tabs.getByRole('tab', { name: 'Explorer' })).toHaveAttribute('aria-selected', 'true');

  // The structure report.
  await tabs.getByRole('tab', { name: 'Structure' }).click();
  await expect(dialog.getByRole('heading', { name: 'Notes that seem to be in the wrong folder' })).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByRole('heading', { name: 'Groups without links between their notes' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('turning the meaning of the notes on asks first, and takes the files picked only when they are the model (ATLAS-001)', async ({ page }) => {
  const errors = await openApp(page);
  const requests = outside(page);
  const { dialog } = await openAtlas(page);
  await dialog.getByRole('button', { name: 'Turn on…' }).click();
  const consent = page.getByRole('dialog', { name: 'Meaning of the notes' });
  await expect(consent).toContainText('about 130 MB');
  await expect(consent).toContainText('never leaves this device');
  await expect(consent.getByRole('button', { name: 'Download (130 MB)' })).toBeVisible();
  // Nothing is downloaded before the user agrees.
  expect(requests).toEqual([]);
  const chooser = page.waitForEvent('filechooser');
  await consent.getByRole('button', { name: 'Choose the files…' }).click();
  await (await chooser).setFiles({ name: 'granite-r2-config.json', mimeType: 'application/json', buffer: Buffer.from('{"not":"the model"}') });
  await expect(consent.getByRole('status')).toContainText('could not be installed');
  await consent.getByRole('button', { name: 'Cancel' }).click();
  await expect(consent).toBeHidden();
  await expect(dialog.getByText('Meaning of the notes: off')).toBeVisible();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

/** With the model's files in ATLAS_MODEL_DIR (the release granite-r2-q8_0-v1): the whole path by meaning. */
test('by meaning: the map, the structure, the search, the notes close to the open one and a link added (ATLAS-001, ATLAS-003..ATLAS-005, ATLAS-008)', async ({ page }) => {
  const dir = process.env.ATLAS_MODEL_DIR;
  test.skip(!dir, 'needs the model files in ATLAS_MODEL_DIR');
  test.setTimeout(600_000);
  const errors = await openApp(page);
  const requests = outside(page);
  const { panel, dialog } = await openAtlas(page);
  await dialog.getByRole('button', { name: 'Turn on…' }).click();
  const consent = page.getByRole('dialog', { name: 'Meaning of the notes' });
  const chooser = page.waitForEvent('filechooser');
  await consent.getByRole('button', { name: 'Choose the files…' }).click();
  await (await chooser).setFiles(['granite-r2-q8_0.gguf', 'granite-r2-tokenizer.json', 'granite-r2-config.json'].map((f) => `${dir}/${f}`));
  await expect(consent).toBeHidden({ timeout: 120_000 });
  await expect(dialog.getByText('Meaning of the notes: on.')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Map by meaning' }).click();
  await expect(dialog.getByText('Placed and grouped by meaning.')).toBeVisible({ timeout: 300_000 });
  // The structure report: notes whose neighbours by meaning are in another folder.
  await dialog.getByRole('tab', { name: 'Structure' }).click();
  await expect(dialog.locator('.atlas-report').first()).toContainText(/ in .*, while \d+ % of its neighbours are in /, { timeout: 60_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
  // ATLAS-003: found by meaning, without the word.
  await panel.getByLabel('Search the folder').fill('dessert sucré');
  const meaning = panel.locator('.folder-meaning');
  await expect(meaning.getByRole('heading', { name: 'By meaning' })).toBeVisible({ timeout: 60_000 });
  await expect(meaning.getByRole('listitem').first()).toContainText(/Cuisine|Tarte/);
  await panel.getByLabel('Search the folder').fill('');
  // ATLAS-004: beside the open note, the notes close in meaning not linked yet, a link added on request.
  // Only notes clearly close are listed (closer than 90 % of the pairs of the folder): the reminder of « Travail », not linked from it.
  await panel.getByRole('button', { name: 'Physique', exact: true }).click();
  await panel.getByRole('button', { name: 'Travail.md', exact: true }).click();
  const close = page.locator('.folder-close');
  await expect(close).toBeVisible({ timeout: 60_000 });
  const first = close.getByRole('listitem').first();
  const target = ((await first.getByRole('button').first().textContent()) ?? '').trim();
  expect(target).toMatch(/\.md$/);
  // Not one of the notes it already links to.
  expect(target).toBe('Physique/Rappel sur le travail.md');
  await first.getByRole('button', { name: 'Link' }).click();
  const name = target.split('/').pop()!.replace(/\.md$/, '');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __folder: Map<string, string> }).__folder.get('Physique/Travail.md'))).toContain(`\n\n[[${name}]]\n`);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});
