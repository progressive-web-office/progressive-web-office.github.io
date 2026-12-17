import { expect, test, type Page } from '@playwright/test';
import { fakeFolder, openApp, openLocalFolder, answer, dismiss } from './helpers';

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
  // ATLAS-032: the space is the explorer in 3D, no tab of its own.
  await expect(tabs.getByRole('tab')).toHaveText(['Links', 'Map by meaning', 'Explorer', 'Structure', 'Timeline', 'Discover', 'Statistics', 'Ask the folder']);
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
  // ATLAS-032: the explorer in 3D, offered only with WebGL 2.
  const threeD = dialog.getByRole('group', { name: 'Dimensions' }).getByRole('button', { name: '3D' });
  if (await threeD.isEnabled()) {
    await threeD.click();
    await expect(tabs.getByRole('tab', { name: 'Explorer' })).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByText(/turn the meaning of the notes on/)).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole('button', { name: 'Explorer' }).click();
    await expect(dialog.locator('sa-explorer')).toBeVisible({ timeout: 60_000 });
  } else await expect(threeD).toHaveAttribute('title', /three dimensions/);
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

test('the links by meaning of the graph are off by default, need the meaning of the notes, and are kept per folder (EMBED-021)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const requests = outside(page);
  const { panel, dialog } = await openAtlas(page);
  const status = dialog.getByRole('status').first();
  await expect(status).toContainText('Notes: 13', { timeout: 30_000 });
  // The meaning of the notes is off: the choice is disabled and says why.
  const choice = dialog.getByRole('checkbox', { name: 'Links by meaning' });
  await expect(choice).toBeDisabled();
  await expect(choice).not.toBeChecked();
  await expect(dialog.getByText('Turn on the meaning of the notes to link them by meaning.')).toBeVisible();
  const written = (await status.textContent()) ?? '';

  // The meaning on, without the model on this device: offered, off by default, 3 notes; none found, and said so.
  await page.evaluate(() => {
    const folders = Object.keys(JSON.parse(localStorage.getItem('pwo.atlas.preferences') ?? '{}'));
    localStorage.setItem('pwo.atlas.meaning', JSON.stringify(Object.fromEntries(folders.map((k) => [k, true]))));
  });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  await expect(dialog.getByText('Meaning of the notes: on.')).toBeVisible();
  await expect(choice).toBeEnabled({ timeout: 60_000 });
  await expect(choice).not.toBeChecked();
  const count = dialog.getByRole('spinbutton', { name: 'Closest notes linked to each note' });
  await expect(count).toHaveValue('3');
  await expect(count).toBeDisabled();
  await choice.check();
  await expect(dialog.getByText('No index of meaning: the model is not on this device.')).toBeVisible({ timeout: 60_000 });
  await count.fill('5');
  await count.press('Tab');
  // The written links are counted as before.
  await expect(status).toHaveText(written);

  // Kept for this folder when the graph is opened again.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  await expect(choice).toBeChecked({ timeout: 60_000 });
  await expect(count).toHaveValue('5');
  await dialog.getByRole('button', { name: 'Close' }).click();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('the graph of the notes, v2: the colour of the links by meaning, the pull and the layout by meaning offered with the meaning only, group palettes kept on this device (ATLAS-036..ATLAS-039)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const requests = outside(page);
  const { panel, dialog } = await openAtlas(page);
  await expect(dialog.getByRole('status').first()).toContainText('Notes: 13', { timeout: 30_000 });
  // ATLAS-036: the links by meaning take a colour of their own, apart from the written links.
  const colours = await dialog.locator('sa-relations').evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.getPropertyValue('--sa-semantic').trim(), style.getPropertyValue('--sa-edge').trim()];
  });
  expect(colours[0]).not.toBe('');
  expect(colours[0]).not.toBe(colours[1]);
  // ATLAS-037, ATLAS-038: without the meaning of the notes, neither the pull nor the layout by meaning.
  await expect(dialog.getByRole('checkbox', { name: 'Pull together by meaning' })).toBeDisabled();
  await expect(dialog.getByRole('slider', { name: 'Strength of the pull by meaning' })).toBeDisabled();
  const layout = dialog.getByRole('combobox', { name: 'Layout' });
  await expect(layout).toHaveValue('links');
  await expect(layout.locator('option[value="meaning"]')).toHaveJSProperty('disabled', true);
  // ATLAS-039: the palette colours the groups (here by folder) and is kept on this device.
  const palette = dialog.getByRole('combobox', { name: 'Group colours' });
  await expect(palette).toHaveValue('muted');
  await dialog.getByRole('combobox', { name: 'Colour by' }).selectOption('folder');
  await palette.selectOption('okabe-ito');
  const swatch = dialog.getByRole('list', { name: 'Legend' }).locator('.atlas-swatch').first();
  await expect(swatch).toHaveAttribute('style', /#E69F00/i);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await panel.getByRole('button', { name: 'Graph of the notes' }).click();
  await expect(palette).toHaveValue('okabe-ito', { timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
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
  await dialog.locator('summary').filter({hasText:'Focus areas'}).click();
  await dialog.getByLabel('One reference text per line').fill('travail mécanique\nrecette de cuisine');
  await dialog.getByRole('button',{name:'Score focus areas'}).click();
  await expect(dialog.getByRole('table',{name:/Groups × focus areas/})).toBeVisible({timeout:60_000});
  await dialog.locator('summary').filter({hasText:'Analysis history'}).click();
  await expect(dialog.getByRole('combobox',{name:'Measure'})).toBeVisible();
  await dialog.getByRole('tab', {name:'Explorer'}).click();
  await dialog.getByRole('group', {name:'Dimensions'}).getByRole('button', {name:'3D'}).click();
  await dialog.locator('sa-space, .atlas-panel p:not(.atlas-busy)').first().waitFor();
  expect(await dialog.getByRole('tabpanel').innerText()).not.toContain('Projection unavailable');
  await expect(dialog.locator('sa-space')).toBeVisible({timeout:60_000});
  await dialog.getByText('3D scene settings', {exact:true}).click();
  await dialog.getByRole('combobox',{name:'Projection',exact:true}).selectOption('orthographic');
  await dialog.getByLabel('Ground grid').check();
  await dialog.getByRole('combobox',{name:'Camera control',exact:true}).selectOption('axes');
  await expect(dialog.getByRole('group',{name:'3D orientation',exact:true})).toBeVisible();
  expect(await dialog.locator('sa-space').evaluate(el => (el as HTMLElement & {getDisplay():{projection:string}}).getDisplay().projection)).toBe('orthographic');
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

test('ATLAS-018, ATLAS-019 personal packages require consent and receive only declared data', async ({page}) => {
  await openApp(page);
  await fakeFolder(page, {'A.md':'Private note body [[B]]', 'B.md':'Another private body'});
  await openLocalFolder(page);
  const panel = page.getByRole('complementary', {name:'Folder'});
  await panel.getByRole('button',{name:'Graph plugins'}).click();
  const manager = page.getByRole('dialog',{name:'Graph plugins'});
  const atlas = manager.getByLabel('Semantic Atlas (built in)');
  await expect(atlas).toBeChecked();
  await atlas.uncheck();
  await manager.getByRole('button',{name:'Close'}).click();
  await panel.getByRole('button',{name:'Graph of the notes'}).click();
  await expect(atlas).not.toBeChecked();
  const pkg = {api:1,id:'sample',name:'Sample',version:'1',author:'Example',permissions:['graph'],
    html:'<output></output><script>const g=JSON.parse(document.querySelector("#pwo-graph").textContent);document.querySelector("output").textContent=JSON.stringify(g);parent.postMessage({type:"pwo.graph.select",id:g.nodes[0].id},"*")</script>'};
  await manager.locator('input[type=file]').setInputFiles({name:'plugin.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pkg))});
  const enabled = manager.getByLabel('Enabled');
  await expect(enabled).not.toBeChecked();
  await enabled.click();
  await dismiss(page);
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await answer(page);
  await manager.getByRole('button',{name:'Open',exact:true}).click();
  await answer(page);
  const view = page.getByRole('dialog',{name:'Sample'});
  const frame = view.locator('iframe');
  await expect(frame).toHaveAttribute('sandbox','allow-scripts');
  const output = frame.contentFrame().locator('output');
  await expect(output).toContainText('A.md');
  expect(JSON.parse((await output.textContent())!).nodes).toEqual(expect.arrayContaining([{id:'A.md',label:'A'},{id:'B.md',label:'B'}]));
  await view.getByRole('button',{name:/Open.*A.md/}).click();
  await expect(view).toBeHidden();
});

test('ATLAS-020 timeline drill-down and independent statistics', async ({page}) => {
  await openApp(page);
  const {dialog} = await openAtlas(page);
  await dialog.getByRole('tab',{name:'Statistics', exact:true}).click();
  await expect(dialog.getByRole('heading',{name:'Folder statistics'})).toBeVisible();
  await dialog.getByRole('tab',{name:'Timeline',exact:true}).click();
  await expect(dialog.getByRole('table')).toBeVisible();
  const cell = dialog.getByRole('table').getByRole('button').first();
  await cell.click();
  await expect(dialog.locator('.atlas-detail-list button').first()).toBeVisible();
});

test('ATLAS-022 reviews the exact request, checks a changed note, then saves an approved revision', async ({page}) => {
  await openApp(page);
  await page.evaluate(async () => {
    localStorage.setItem('pwo.ai', JSON.stringify({provider:'custom',profiles:{custom:{baseUrl:location.origin+'/test-ai',model:'test'}}}));
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('review-fixture',{create:true});
    const note = await folder.getFileHandle('Orbit.md',{create:true});
    const writer = await note.createWritable();
    await writer.write('Orbit source'); await writer.close();
    Object.defineProperty(window,'showDirectoryPicker',{value:async () => folder,configurable:true});
  });
  let calls = 0;
  await page.route('**/test-ai/chat/completions', async route => {
    calls++;
    const req = route.request().postDataJSON() as {messages:{content:string}[]};
    const prompt = JSON.parse(req.messages.at(-1)!.content);
    const answer = prompt.notes ? {edits:[{path:'Orbit.md',content:'Reviewed orbit'}]} : {answer:'Orbital notes',sources:[1]};
    await route.fulfill({json:{choices:[{message:{content:JSON.stringify(answer)}}]}});
  });
  await openLocalFolder(page);
  await page.getByRole('button',{name:'Graph of the notes'}).click();
  const dialog = page.getByRole('dialog',{name:'Graph of the notes'});
  await dialog.getByRole('tab',{name:'Ask the folder'}).click();
  await dialog.getByRole('textbox',{name:'Ask a question about your notes'}).fill('Orbit');
  await dialog.getByRole('button',{name:'Find sources in the folder'}).click();
  await dialog.getByRole('button',{name:'Review the request'}).click();
  await expect(dialog.locator('pre').first()).toContainText('Orbit source');
  expect(calls).toBe(0);
  await dialog.getByRole('button',{name:/Send to/}).click();
  await expect(dialog.getByText('Orbital notes',{exact:true})).toBeVisible();
  const propose = dialog.getByRole('button',{name:'Preview revision request'});
  const send = dialog.getByRole('button',{name:/Send to/});
  await propose.click();
  // The revision request comes once the note is read: its own Send, after the question's.
  await expect(send).toHaveCount(2);
  await expect(dialog.locator('pre').last()).toContainText('Orbit source');
  expect(calls).toBe(1);
  await send.last().click();
  const apply = dialog.getByRole('button',{name:'Apply this change'});
  await expect(apply).toBeVisible();
  const saved = (value?: string) => page.evaluate(async value => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('review-fixture');
    const file = await dir.getFileHandle('Orbit.md');
    if (value) {const w = await file.createWritable(); await w.write(value); await w.close();}
    return (await file.getFile()).text();
  }, value);
  await saved('Concurrent orbit');
  await apply.click();
  await expect(dialog.getByText(/Could not update this revision/)).toBeVisible();
  expect(await saved()).toBe('Concurrent orbit');
  await propose.click();
  await expect(send).toHaveCount(2);
  await expect(dialog.locator('pre').last()).toContainText('Concurrent orbit');
  await send.last().click();
  await apply.click();
  await expect(dialog.getByText('Change saved',{exact:true})).toBeVisible();
  expect(await saved()).toBe('Reviewed orbit');
});

test('ATLAS-019 shares full Markdown only after folder consent and supports a small screen', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await openApp(page);
  await fakeFolder(page,{'One.md':'# A private note\n\nFull body'});
  await openLocalFolder(page);
  await page.getByRole('button',{name:'Graph plugins'}).click();
  const manager = page.getByRole('dialog',{name:'Graph plugins'});
  const pkg = {api:1,id:'reader',name:'Reader',version:'1',author:'User',permissions:['graph','note-text'],
    html:'<output></output><script>document.querySelector("output").textContent=JSON.parse(document.querySelector("#pwo-graph").textContent).nodes[0].text</script>'};
  await manager.locator('input[type=file]').setInputFiles({name:'reader.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pkg))});
  await manager.getByLabel('Enabled').check();
  expect(await answer(page)).toMatch(/full note text/i);
  await manager.getByRole('button',{name:'Open',exact:true}).click();
  await dismiss(page);
  await expect(page.locator('iframe[title=Reader]')).toHaveCount(0);
  await manager.getByRole('button',{name:'Open',exact:true}).click();
  await answer(page);
  await expect(page.frameLocator('iframe[title=Reader]').locator('output')).toHaveText('# A private note\n\nFull body');
});

test('ATLAS-015, ATLAS-016, ATLAS-021 the guided visit and submap return to their saved camera', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await openApp(page);
  const notes = Object.fromEntries(Array.from({length:26},(_,i) => [
    (i < 22 ? 'Reading/' : 'Other/') + 'Note'+i+'.md', 'Reading note '+i+' [[Note'+((i+1)%26)+']]',
  ]));
  await fakeFolder(page,notes); await openLocalFolder(page);
  const panel = page.getByRole('complementary',{name:'Folder'});
  await panel.getByRole('button',{name:'Graph of the notes'}).click();
  const dialog = page.getByRole('dialog',{name:'Graph of the notes'});
  await dialog.getByRole('tab',{name:'Explorer'}).click();
  const graph = dialog.locator('sa-explorer');
  await expect(graph).toBeVisible();
  // Use the exposed selection event after choosing a particular accessible note.
  await graph.evaluate(el=>{
    (el as HTMLElement & {select(id:string):void}).select('Reading/Note0.md');
    el.dispatchEvent(new CustomEvent('sa-select',{detail:{id:'Reading/Note0.md'},bubbles:true}));
  });
  const state = () => graph.evaluate(el=>(el as HTMLElement & {getViewState():{camera:object;selected:string}}).getViewState());
  await graph.evaluate(async el => {
    (el as HTMLElement & {centerOn(id:string,opts:{animate:boolean}):boolean}).centerOn('Reading/Note0.md',{animate:false});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const full = await state();
  await dialog.getByRole('combobox',{name:'Open submap'}).selectOption('folder');
  await dialog.getByRole('button',{name:'Open submap'}).click();
  await expect(dialog.getByRole('heading',{name:'Reading',exact:true})).toBeVisible();
  expect(await graph.evaluate(el=>(el as HTMLElement & {data:{nodes:unknown[]}}).data.nodes.length)).toBe(22);
  await dialog.getByRole('button',{name:'Return to full map'}).click();
  expect((await state()).camera).toEqual(full.camera);
  await dialog.getByRole('button',{name:'Guided visit',exact:true}).click();
  await dialog.getByRole('button',{name:'Next note',exact:true}).click();
  await expect(dialog.getByText('Stop 2',{exact:false})).toBeVisible();
  await graph.evaluate(async () => {await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  const stop = await state();
  await dialog.locator('.atlas-card').getByRole('button',{name:'Open',exact:true}).click();
  await panel.getByRole('button',{name:'Return to graph'}).click();
  await expect(graph).toBeVisible();
  expect((await state()).selected).toEqual(stop.selected);
  expect((await state()).camera).toEqual(stop.camera);
});

test('says the graph could not be drawn without pointing to a list it does not show (ATLAS-002)', async ({ page }) => {
  // The engine refused, as by a host's content security policy.
  await page.route(/\/assets\/engine-[^/]*\.wasm$/, (route) => route.abort('blockedbyclient'));
  await openApp(page);
  const { dialog } = await openAtlas(page);
  await expect(dialog.getByText('The graph could not be drawn.', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText(/see the list below/)).toHaveCount(0);
});
