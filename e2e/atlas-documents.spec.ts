import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@pdfme/pdf-lib';
import { fakeFolder, openApp, openFile, openLocalFolder } from './helpers';

/** Documents of several formats, as if dropped together (FILE-027), and files that are not documents. */
const FILES: Record<string, string> = {
  'Rapport.md': '# Le littoral\n\nLa côte est douce en hiver et chaude en été, avec des vents réguliers.\n\n## La pluie\n\nIl pleut surtout en automne, entre octobre et décembre, parfois très fort.\n\n# L’économie\n\nLa pêche et le tourisme font vivre la plupart des habitants du port.\n',
  'Page.html': '<html><body><h1>Le port</h1><p>Les bateaux partent à l’aube vers les zones de pêche au large.</p></body></html>',
  'Villes.csv': 'Ville,Remarque\nSète,Un port sur la mer et sur l’étang\n',
  'Lettre.rtf': '{\\rtf1\\ansi Chère amie, le vent a soufflé toute la semaine sur la côte.\\par}',
  'Code/outil.py': 'print("pas un document")\n',
};

function outside(page: Page): string[] {
  const out: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith('http://localhost:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) out.push(url);
  });
  return out;
}

test('the documents of a folder, of every format, in an atlas: documents, sections, paragraphs, a document zoomed into, a passage opened at its place (ATLAS-024..ATLAS-026, ATLAS-029)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const requests = outside(page);
  await fakeFolder(page, FILES);
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Atlas of the documents' }).click();
  const dialog = page.getByRole('dialog', { name: 'Atlas of the documents' });
  await expect(dialog.getByRole('tablist', { name: 'Views of the notes' }).getByRole('tab')).toHaveText(['Map by meaning', 'Explorer', 'Space', 'Links', 'Structure']);
  // Without the model: their structure only, nothing downloaded (ATLAS-029).
  await expect(dialog.getByText('Meaning of the notes: off')).toBeVisible();
  await expect(dialog.getByLabel('Level')).toHaveValue('documents');
  await dialog.getByRole('tab', { name: 'Links' }).click();
  const table = dialog.getByRole('table', { name: 'Links between the notes' });
  await expect(table.getByRole('rowheader')).toHaveText(['Lettre', 'Page', 'Rapport', 'Villes'], { timeout: 30_000 });
  // The sections of every document, named with their document.
  await dialog.getByLabel('Level').selectOption('sections');
  await expect(dialog.getByLabel('Level')).toHaveValue('sections');
  await expect(table.getByRole('rowheader')).toContainText(['Lettre — Lettre', 'Le port — Page', 'Le littoral — Rapport', 'La pluie — Rapport', 'L’économie — Rapport', 'Villes — Villes'], { timeout: 30_000 });
  // Zoomed into one document: its paragraphs.
  await dialog.getByLabel('Document').selectOption({ label: 'Rapport' });
  const one = page.getByRole('dialog', { name: 'Atlas of Rapport' });
  await one.getByLabel('Level').selectOption('paragraphs');
  await expect(one.getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader')).toHaveText(['La côte est douce en hiver et chaude…', 'Il pleut surtout en automne, entre octobre et…', 'La pêche et le tourisme font vivre la…'], { timeout: 30_000 });
  // A paragraph opens its document at its place.
  await one.getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader', { name: /Il pleut surtout/ }).getByRole('button').click();
  await expect(one).toBeHidden();
  await expect(page.locator('.doc-page h1').first()).toHaveText('Le littoral');
  await expect(page.locator('.find-bar input[type=search]')).toHaveValue('Il pleut surtout en automne, entre octobre et décembre,');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('the atlas of the open document, from its menu, at its paragraphs (ATLAS-027)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  await fakeFolder(page, FILES);
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', { name: 'Folder' });
  await panel.getByRole('button', { name: 'Rapport.md' }).click();
  await expect(page.locator('.doc-page h1').first()).toHaveText('Le littoral');
  await page.getByRole('button', { name: 'Atlas of this document' }).click({ force: true }).catch(async () => {
    await page.getByRole('button', { name: /More/ }).first().click();
    await page.getByRole('button', { name: 'Atlas of this document' }).click();
  });
  const dialog = page.getByRole('dialog', { name: 'Atlas of Rapport' });
  await expect(dialog.getByLabel('Level')).toHaveValue('paragraphs');
  await expect(dialog.getByLabel('Level').getByRole('option')).toHaveText(['Sections', 'Paragraphs']);
  await dialog.getByRole('button', { name: 'Repeats and outliers' }).click();
  await expect(dialog.getByText('Turn the meaning on to find the passages that repeat each other.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  expect(errors).toEqual([]);
});

/** With the model's files in ATLAS_MODEL_DIR: the passages by meaning, their bridges and the report of a document. */
test('by meaning: the bridges between documents and the passages of a document that repeat each other (ATLAS-027, ATLAS-028, ATLAS-030)', async ({ page }) => {
  const dir = process.env.ATLAS_MODEL_DIR;
  test.skip(!dir, 'needs the model files in ATLAS_MODEL_DIR');
  test.setTimeout(600_000);
  const errors = await openApp(page);
  const requests = outside(page);
  // At least ten paragraphs: semantic-atlas groups by meaning from ten items.
  await fakeFolder(page, {
    ...FILES,
    'Cuisine.md': '# Pâtes\n\nPétrir la farine avec les œufs, puis laisser reposer la pâte une heure.\n\n# Sauce\n\nFaire revenir l’ail et les tomates dans l’huile d’olive à feu doux.\n\n# Dessert\n\nBattre les jaunes avec le sucre, puis ajouter le mascarpone et le café.\n',
    'Notes.md': '# Le climat\n\nIl pleut surtout en automne, entre octobre et décembre, parfois très fort.\n\n# Recette\n\nMélanger la farine, le beurre et une pincée de sel, puis un peu d’eau.\n\n# Encore le climat\n\nEn automne, d’octobre à décembre, il pleut beaucoup et parfois très fort.\n',
  });
  await openLocalFolder(page);
  await page.getByRole('complementary', { name: 'Folder' }).getByRole('button', { name: 'Atlas of the documents' }).click();
  const dialog = page.getByRole('dialog', { name: 'Atlas of the documents' });
  await dialog.getByRole('button', { name: 'Turn on…' }).click();
  const consent = page.getByRole('dialog', { name: 'Meaning of the notes' });
  const chooser = page.waitForEvent('filechooser');
  await consent.getByRole('button', { name: 'Choose the files…' }).click();
  await (await chooser).setFiles(['granite-r2-q8_0.gguf', 'granite-r2-tokenizer.json', 'granite-r2-config.json'].map((f) => `${dir}/${f}`));
  await expect(consent).toBeHidden({ timeout: 120_000 });
  // The paragraphs, placed by meaning.
  await dialog.getByLabel('Level').selectOption('paragraphs');
  const atlas = page.getByRole('dialog', { name: 'Atlas of the documents' });
  await atlas.getByRole('tab', { name: 'Map by meaning' }).click();
  await expect(atlas.getByText('Placed and grouped by meaning.')).toBeVisible({ timeout: 300_000 });
  // The card of a passage: its bridges to the other documents.
  await atlas.getByRole('tab', { name: 'Explorer' }).click();
  await expect(atlas.locator('sa-explorer')).toBeVisible({ timeout: 120_000 });
  await atlas.getByRole('searchbox', { name: 'Filter by title' }).fill('Il pleut surtout');
  await atlas.locator('sa-explorer').evaluate((el) => {
    const e = el as HTMLElement & { data: { nodes: { id: string; label: string }[] }; select(id: string): void };
    // The same paragraph is in « Rapport » and in « Notes »: either has a bridge to the other.
    const n = e.data.nodes.find((x) => x.label.startsWith('Il pleut surtout'));
    if (n) {
      e.select(n.id);
      e.dispatchEvent(new CustomEvent('sa-select', { detail: { id: n.id } }));
    }
  });
  await expect(atlas.getByRole('heading', { name: 'Close passages in other documents' })).toBeVisible({ timeout: 60_000 });
  await expect(atlas.locator('.atlas-doc-card li').first()).toContainText(/Il pleut surtout|En automne/);
  await expect(atlas.locator('.atlas-doc-card li').first()).toContainText(/— (Notes|Rapport)$/);
  // One document: the passages that repeat each other.
  await atlas.getByLabel('Document').selectOption({ label: 'Notes' });
  const one = page.getByRole('dialog', { name: 'Atlas of Notes' });
  await one.getByRole('button', { name: 'Repeats and outliers' }).click();
  await expect(one.getByRole('heading', { name: 'Passages that repeat each other' })).toBeVisible({ timeout: 120_000 });
  await expect(one.locator('.atlas-doc-report li').first()).toContainText(/Il pleut surtout|En automne/);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('the atlas of an open PDF, from its file tools: its pages and paragraphs (ATLAS-024, ATLAS-027)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const lines = [['The coast is mild in winter and warm in summer.', 'It rains mostly in the autumn, in October.'], ['Fishing and tourism give work to the town.']];
  for (const texts of lines) {
    const p = pdf.addPage([595, 842]);
    texts.forEach((text, i) => p.drawText(text, { x: 72, y: 760 - i * 40, size: 14, font }));
  }
  await openFile(page, 'coast.pdf', Buffer.from(await pdf.save()), 'application/pdf');
  await expect(page.locator('.pdf-page').first().locator('.textLayer span').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.header-actions').getByRole('button', { name: 'Atlas of this document' }).click();
  const dialog = page.getByRole('dialog', { name: 'Atlas of coast' });
  await expect(dialog.getByLabel('Level')).toHaveValue('paragraphs');
  await dialog.getByRole('tab', { name: 'Links' }).click();
  await expect(dialog.getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader')).toHaveText(['The coast is mild in winter and warm…', 'It rains mostly in the autumn, in October.', 'Fishing and tourism give work to the town.'], { timeout: 30_000 });
  await dialog.getByLabel('Level').selectOption('sections');
  await expect(page.getByRole('dialog', { name: 'Atlas of coast' }).getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader')).toHaveText(['Page 1', 'Page 2'], { timeout: 30_000 });
  await page.getByRole('dialog', { name: 'Atlas of coast' }).getByRole('button', { name: 'Close' }).click();
  expect(errors).toEqual([]);
});

/** With a real PDF in ATLAS_REAL_PDF (kept out of the repository; large ones too, up to what PWO opens): its atlas, from its file tools. */
test('the atlas of a real PDF opened in the app (ATLAS-024, ATLAS-027)', async ({ page }) => {
  const file = process.env.ATLAS_REAL_PDF;
  test.skip(!file, 'needs a PDF in ATLAS_REAL_PDF');
  test.setTimeout(600_000);
  const errors = await openApp(page);
  let alert = '';
  page.on('dialog', (d) => {
    alert = d.message();
    void d.accept();
  });
  const name = file!.split('/').pop()!;
  // By its path: Playwright passes no more than 50 MB in memory.
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.header-actions').getByRole('button', { name: 'Open', exact: true }).click();
  await (await chooser).setFiles(file!);
  await expect(page.locator('.pdf-page').first()).toBeVisible({ timeout: 120_000 });
  await page.locator('.header-actions').getByRole('button', { name: 'Atlas of this document' }).click();
  const dialog = page.getByRole('dialog', { name: `Atlas of ${name.replace(/\.pdf$/i, '')}` });
  await expect(dialog).toBeVisible({ timeout: 300_000 });
  expect(alert).toBe('');
  await dialog.getByRole('tab', { name: 'Links' }).click();
  await expect.poll(async () => dialog.getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader').count(), { timeout: 120_000 }).toBeGreaterThan(10);
  await dialog.getByLabel('Level').selectOption('sections');
  await expect(page.getByRole('dialog', { name: /^Atlas of / }).getByRole('table', { name: 'Links between the notes' }).getByRole('rowheader').first()).toHaveText('Page 1', { timeout: 120_000 });
  expect(errors).toEqual([]);
});
