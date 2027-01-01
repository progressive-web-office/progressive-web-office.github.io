import { readFile } from 'node:fs/promises';
import { expect, test, type FrameLocator } from '@playwright/test';

async function openPhoneSide(ui:FrameLocator, side:'left'|'right') {
  await ui.getByRole('button',{name:'Menu',exact:true}).click();
  await ui.locator(`[data-ribbon="${side}"]`).click();
}

for (const width of [1440,390]) test(`MODULE-017 / MODULE-018 enables the bundled title filter at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Coffre synthétique');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:/Nouvelle note/}).click();
  await ui.getByLabel('Titre de la note').fill('Terrain Lune');
  await ui.locator('#create-note').click();
  await expect(ui.locator('.note-file-title')).toContainText('Terrain Lune');
  await ui.locator('.ProseMirror').first().click();
  const mod=await page.evaluate(()=>/Mac|iPad|iPhone/.test(navigator.platform)) ? 'Meta' : 'Control';
  await page.keyboard.press(mod+'+,');
  const settings=ui.getByRole('dialog',{name:'Paramètres',exact:true});
  await settings.getByRole('searchbox').fill('Filtre de titres');
  await settings.getByRole('button',{name:'Filtre de titres',exact:true}).click();
  const dialog=ui.getByRole('dialog',{name:'Modules complémentaires'});
  await dialog.getByRole('button',{name:'Activer le filtre de titres'}).click();
  await dialog.getByLabel('Titre contenant').fill('terrain');
  await dialog.getByRole('button',{name:'Rechercher les titres'}).click();
  await expect(dialog.getByRole('button',{name:'Terrain Lune'})).toBeVisible();
  await dialog.getByRole('button',{name:'Terrain Lune'}).click();
  await dialog.getByRole('button',{name:'Désactiver'}).click();
  await expect(dialog.getByRole('button',{name:'Terrain Lune'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Fermer'}).click();
  await expect(dialog).toBeHidden();
});

test('MODULE-020 renames a note through the native title control and reopens its saved draft',async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Avant');
  await ui.locator('#create-note').click();
  await ui.locator('#view .ProseMirror').last().fill('Mon brouillon');
  const title=ui.locator('.note-file-title');
  await title.click();
  const input=ui.getByRole('textbox',{name:/Nouveau nom de la note/});
  await input.fill('Après');
  await input.press('Escape');
  await expect(title).toHaveText('Avant');
  await title.focus();
  await title.press('F2');
  await input.fill('Après');
  await input.press('Enter');
  await expect(title).toHaveText('Après');
  await page.reload();
  await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
  await ui.locator('#tree button.fs-file').filter({hasText:'Après.md'}).click();
  await expect(ui.locator('#view .ProseMirror').last()).toContainText('Mon brouillon');
});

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
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Éditeur Markdown simple'}).click();
  await page.getByLabel('Nom de la nouvelle note').fill('Essai navigateur');
  await page.getByRole('button', {name:'Créer la note'}).click();
  await page.getByLabel('Texte Markdown').fill('Parcours synthétique PWO');
  await page.getByRole('button', {name:'Enregistrer', exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Note enregistrée.');
  await page.reload();
  await expect(login).toHaveValue(username);
  await page.getByLabel('Mot de passe', {exact:true}).fill('Test carnet synthétique');
  await page.getByRole('button', {name:'Ouvrir le carnet'}).click();
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Éditeur Markdown simple'}).click();
  await expect(page.getByRole('tab',{name:/Essai navigateur/})).toHaveAttribute('aria-selected','true');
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
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Éditeur Markdown simple'}).click();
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
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Éditeur Markdown simple'}).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Lune', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Texte Markdown' })).toHaveValue(/Marqueur synthétique natif\./);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter le coffre chiffré' }).click();
  const file = await (await downloaded).path();
  expect(await readFile(file!)).toEqual(await readFile(fixture));
});

test('MODULE-006 edit and reopen a note in the shared desktop workspace', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact:true}).fill('Observatoire');
  await page.getByRole('button', {name:'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click({timeout:8000});
  await ui.getByLabel('Titre de la note').fill('Astronomy');
  await ui.locator('#create-note').click();
  await ui.locator('#note-modes [data-mode=code]').click();
  const source = '---\ntags: [science]\n---\n\n# Astronomy\n\nA telescope for [[Stars]].\n';
  await ui.getByRole('textbox', {name:'Code Markdown de la note'}).fill(source);
  await ui.locator('#save').click();
  await ui.locator('#note-modes [data-mode=visual]').click();
  await expect(ui.locator('.ProseMirror[contenteditable=true]').first()).toContainText('telescope');
  await expect(ui.locator('.note-properties').first()).toContainText('science');
  await ui.locator('#note-modes [data-mode=reading]').click();
  await expect(ui.locator('.note-reading')).toContainText('telescope');
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Changer de coffre'}).click();
  await page.getByRole('button', {name:'Ouvrir le carnet'}).click();
  await expect(ui.locator('#tree')).toContainText('Astronomy');
  await ui.locator('#note-modes [data-mode=code]').click();
  await expect(ui.getByRole('textbox', {name:'Code Markdown de la note'})).toHaveValue(source);
});

test('MODULE-006 keeps a conflicting rich notebook draft open when changing vaults', async ({page,context}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact:true}).fill('Deux fenêtres');
  await page.getByRole('button', {name:'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Observation');
  await ui.locator('#create-note').click();
  await ui.locator('[data-mode=code]').click();
  const other = await context.newPage();
  await other.goto('./?module=ardoisix');
  await other.getByRole('button', {name:'Ouvrir le carnet'}).click();
  const second = other.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await second.locator('[data-mode=code]').click();
  await second.locator('.note-source').fill('Version enregistrée');
  await second.locator('#save').click();
  await expect(second.locator('#save')).toBeDisabled();
  await ui.locator('.note-source').fill('Brouillon concurrent');
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button', {name:'Changer de coffre'}).click();
  await expect(page.locator('.aw-notebook > [role=status]')).not.toBeEmpty();
  await expect(ui.locator('.note-source')).toHaveValue('Brouillon concurrent');
  await expect(second.locator('.note-source')).toHaveValue('Version enregistrée');
});

test('MODULE-006 touch editing in an encrypted vault blocks external images and reopens the note', async ({browser}) => {
  const context = await browser.newContext({viewport:{width:412,height:860},hasTouch:true,isMobile:true});
  try {
    const page = await context.newPage();
    const external: string[] = [];
    await context.route('https://image.invalid/**', route => { external.push(route.request().url()); return route.abort(); });
    await page.goto('http://localhost:4173/?module=ardoisix');
    await page.getByLabel('Nom du coffre', {exact:true}).fill('Ciel');
    await page.getByLabel('Chiffré', {exact:true}).check();
    await page.getByLabel('Mot de passe', {exact:true}).fill('Exemple synthétique');
    await page.getByLabel('Confirmer le mot de passe').fill('Exemple synthétique');
    await page.getByRole('button', {name:'Créer le carnet'}).tap();
    const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await expect(ui.locator('.scope')).toContainText('Coffre chiffré');
    await openPhoneSide(ui,'left');
    await ui.locator('#new').tap();
    await ui.getByLabel('Titre de la note').fill('Lune');
    await ui.locator('#create-note').tap();
    await ui.locator('[data-mode=code]').tap();
    const text='Une observation.\n\n![Image](https://image.invalid/prive.png)\n';
    await ui.locator('.note-source').fill(text);
    await ui.getByRole('button',{name:'Menu',exact:true}).tap();
    await ui.locator('.ardoisix-sheet-scrim').tap({position:{x:10,y:15}});
    await ui.locator('#save').tap();
    await ui.locator('[data-mode=visual]').tap();
    await expect(ui.locator('.ProseMirror').first()).toContainText('Une observation');
    expect(external).toEqual([]);
    await page.reload();
    await page.getByLabel('Mot de passe', {exact:true}).fill('Exemple synthétique');
    await page.getByRole('button',{name:'Ouvrir le carnet'}).tap();
    await ui.locator('[data-mode=code]').tap();
    await expect(ui.locator('.note-source')).toHaveValue(text);
  } finally { await context.close(); }
});

test('MODULE-007 delete a locked local vault only after confirming its exact name', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact:true}).fill('Ciel');
  await page.getByLabel('Chiffré', {exact:true}).check();
  await page.getByLabel('Mot de passe', {exact:true}).fill('Exemple synthétique');
  await page.getByLabel('Confirmer le mot de passe').fill('Exemple synthétique');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await page.getByText('Actions du coffre',{exact:true}).click()
  await page.getByRole('button',{name:'Changer de coffre'}).click();
  await page.getByRole('button',{name:'Supprimer ce coffre'}).click();
  const confirm=page.getByRole('button',{name:'Supprimer définitivement'});
  await page.getByLabel('Retapez le nom du coffre').fill('ciel');
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Retapez le nom du coffre').fill('Ciel');
  await confirm.click();
  await expect(page.getByRole('status')).toContainText('supprimé');
  await page.reload();
  await expect(page.getByLabel('Nom du coffre',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Supprimer ce coffre'})).toHaveCount(0);
});

test('MODULE-008 compact frame, actionable empty notebook and real calendar', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Terrain');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  const first=ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:/Nouvelle note/});
  await expect(first).toBeVisible({timeout:4000});
  const frame=await page.locator('iframe').boundingBox();
  expect(frame!.y).toBeLessThan(55);
  const month=ui.locator('.daily-month');
  const before=await month.textContent();
  await ui.getByRole('button',{name:'Mois suivant'}).click();
  await expect(month).not.toHaveText(before!);
  await first.click();
  await ui.getByLabel('Titre de la note').fill('Relevé');
  await ui.locator('#create-note').click();
  await expect(ui.locator('.note-file-title')).toContainText('Relevé');
  await expect(first).toBeHidden();
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Station');
  await ui.locator('#create-note').click();
  await ui.locator('[data-mode=code]').click();
  await ui.locator('.note-source:visible').fill('Voir [[Relevé]].');
  await ui.locator('#save').click();
  const outgoing=ui.getByRole('region',{name:'Liens sortants'});
  await outgoing.getByRole('button',{name:'Relevé'}).click();
  const backlink=ui.getByRole('region',{name:'Liens entrants'}).getByRole('button',{name:/Station/});
  await expect(backlink).toContainText('Voir');
  await backlink.click();
  await expect(backlink).toHaveCount(0);
  await expect(outgoing.getByRole('button',{name:'Relevé'})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  const sections=ui.getByRole('navigation',{name:'Volets du carnet'});
  await openPhoneSide(ui,'right');
  await expect(month).toBeVisible();
  await expect(ui.locator('.desk')).toBeHidden();
  await sections.getByRole('button',{name:'Notes',exact:true}).click();
  await expect(ui.locator('#tree')).toContainText('Relevé');
  await sections.getByRole('button',{name:'Éditeur'}).click();
  await expect(ui.locator('.note-file-title:visible')).toContainText('Station');
});

test('MODULE-009 browser documents lists independent vaults and selects the locked one', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Terrain');
  await page.getByLabel('Chiffré',{exact:true}).check();
  await page.getByLabel('Mot de passe',{exact:true}).fill('Exemple synthétique');
  await page.getByLabel('Confirmer le mot de passe').fill('Exemple synthétique');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:/Nouvelle note/}).click();
  await ui.getByLabel('Titre de la note').fill('Titre confidentiel de test');
  await ui.locator('#create-note').click();
  await expect(ui.locator('.note-file-title')).toContainText('confidentiel');
  await page.goto('./?module=ardoisix');
  await page.getByRole('button',{name:'Nouveau coffre'}).click();
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await expect(ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:/Nouvelle note/})).toBeVisible();
  await page.goto('./');
  await page.getByRole('button',{name:'In this browser',exact:true}).click();
  const vaults=page.getByRole('region',{name:'Vaults'});
  await expect(vaults.getByRole('button',{name:'Documents',exact:true})).toHaveCount(1);
  await expect(vaults).toContainText('Atelier');
  await expect(vaults).toContainText('Terrain');
  await expect(vaults).not.toContainText('confidentiel');
  await vaults.getByRole('link',{name:/Terrain/}).click();
  await expect(page.getByLabel('Coffre à ouvrir')).toHaveValue('current');
  await expect(page.getByLabel('Mot de passe',{exact:true})).toBeFocused();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.goto('./');
  await page.getByRole('button',{name:'In this browser',exact:true}).click();
  await vaults.getByRole('link',{name:/Atelier/}).click();
  await expect(ui.locator('.library h1')).toHaveText('Atelier');
});

test('MODULE-009 the single Documents vault keeps existing nested files in place', async ({page}) => {
  await page.goto('./');
  await page.evaluate(async () => {
    const root=await navigator.storage.getDirectory();
    const documents=await root.getDirectoryHandle('Documents',{create:true});
    const folder=await documents.getDirectoryHandle('Figures',{create:true});
    const handle=await folder.getFileHandle('diagram.bin',{create:true});
    const stream=await handle.createWritable();
    await stream.write(new Uint8Array([0,31,255]));
    await stream.close();
  });
  await page.getByRole('button',{name:'In this browser',exact:true}).click();
  const vaults=page.getByRole('region',{name:'Vaults',exact:true});
  await expect(vaults.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toContainText('Figures/diagram.bin');
  await vaults.getByRole('button',{name:'Documents',exact:true}).click();
  await expect(page.locator('.folder-panel')).toContainText('Figures');
  const bytes=await page.evaluate(async () => {
    const root=await navigator.storage.getDirectory();
    const documents=await root.getDirectoryHandle('Documents');
    const folder=await documents.getDirectoryHandle('Figures');
    const file=await (await folder.getFileHandle('diagram.bin')).getFile();
    return Array.from(new Uint8Array(await file.arrayBuffer()));
  });
  expect(bytes).toEqual([0,31,255]);
});

test('MODULE-010 dock panels move between sides and resize without discarding the editor', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Panneaux');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  const left=ui.getByRole('complementary',{name:'Panneau latéral gauche'});
  const right=ui.getByRole('complementary',{name:'Panneau latéral droit'});
  const separator=ui.getByRole('separator',{name:'Largeur du panneau gauche'});
  await expect(separator).toBeVisible({timeout:4000});
  const buttons=left.locator('.library-nav button');
  const explorer=(await buttons.nth(0).boundingBox())!;
  const search=(await buttons.nth(1).boundingBox())!;
  expect(search.x).toBeGreaterThan(explorer.x);
  expect(search.y).toBe(explorer.y);
  const original=(await left.boundingBox())!.width;
  await separator.press('ArrowRight');
  expect((await left.boundingBox())!.width).toBe(original+16);
  const handle=(await separator.boundingBox())!;
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down();
  await page.mouse.move(handle.x+60,handle.y+handle.height/2,{steps:5});
  await page.mouse.up();
  expect((await left.boundingBox())!.width).toBeGreaterThan(original+55);
  await right.getByRole('button',{name:'Options du panneau Calendrier'}).click();
  await ui.getByRole('menuitem',{name:'Déplacer à gauche'}).click();
  await expect(left.locator('.daily-month')).toBeVisible();
  await expect(right.locator('.daily-month')).toHaveCount(0);
  await left.getByRole('button',{name:'Options du panneau Calendrier'}).press('Enter');
  await ui.getByRole('menuitem',{name:'Déplacer à droite'}).press('Enter');
  await expect(right.locator('.daily-month')).toBeVisible();
});

test('MODULE-010 native start actions, searchable settings and About share the notebook document',async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  const start=ui.getByRole('navigation',{name:'Aucune note ouverte'});
  await expect(start.getByRole('button',{name:/Nouvelle note/})).toBeVisible({timeout:4000});
  await expect(start.getByRole('button',{name:/Palette de commandes/})).toBeVisible();
  await start.getByRole('button',{name:/Aller au fichier/}).focus();
  const apple=await page.evaluate(()=>/Mac|iPad|iPhone/.test(navigator.platform));
  const mod=apple ? 'Meta' : 'Control';
  await page.keyboard.press(mod+'+,');
  const settings=ui.getByRole('dialog',{name:'Paramètres',exact:true});
  await settings.getByRole('searchbox').fill('wikiliens');
  await expect(settings.locator('[data-setting=showWikiBrackets]')).toBeVisible();
  await settings.locator('[data-setting=showWikiBrackets] input').check();
  await expect(ui.locator('body')).toHaveClass(/show-wiki-brackets/);
  await settings.getByRole('button',{name:'Fermer les paramètres'}).click();
  await ui.getByRole('button',{name:'À propos',exact:true}).click();
  const about=ui.getByRole('dialog',{name:'À propos d’Ardoisix'});
  await expect(about).toContainText('Progressive Web Office');
  await expect(about).toContainText('navigateur');
  await about.getByRole('button',{name:'Fermer',exact:true}).click();
  await start.getByRole('button',{name:/Nouvelle note/}).focus();
  await expect(start.getByRole('button',{name:/Nouvelle note/})).toContainText(apple ? '⌘ ⌥ N' : 'Ctrl+Alt+N');
  await page.keyboard.press(mod+'+Alt+n');
  await expect(ui.getByLabel('Titre de la note')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press(mod+'+p');
  await expect(ui.getByRole('dialog',{name:'Palette de commandes'})).toBeVisible();
});

test('MODULE-010 touch docking keeps the draft and can reopen a closed panel', async ({browser})=>{
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();
    await page.goto('http://localhost:4173/?module=ardoisix');
    await page.getByLabel('Nom du coffre',{exact:true}).fill('Terrain');
    await page.getByRole('button',{name:'Créer le carnet'}).tap();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:/Nouvelle note/}).tap();
    await ui.getByLabel('Titre de la note').fill('Observation');
    await ui.locator('#create-note').tap();
    await ui.locator('#note-modes [data-mode=code]').tap();
    await ui.locator('.note-source').fill('Brouillon sur le terrain');
    await openPhoneSide(ui,'right');
    await ui.getByRole('button',{name:'Options du panneau Calendrier'}).tap();
    await ui.getByRole('menuitem',{name:'Déplacer à gauche'}).tap();
    await ui.locator('[data-area=library]').tap();
    await expect(ui.locator('.daily-month')).toBeVisible();
    await ui.getByRole('button',{name:'Options du panneau Calendrier'}).tap();
    await ui.getByRole('menuitem',{name:'Fermer le panneau'}).tap();
    await ui.locator('[data-area=editor]').tap();
    await expect(ui.locator('.note-source')).toHaveValue('Brouillon sur le terrain');
    await ui.getByText('Panneaux',{exact:true}).tap();
    await ui.locator('.browser-panel-picker').getByRole('button',{name:'Calendrier'}).tap();
    await expect(ui.locator('.daily-month')).toBeVisible();
  } finally {await context.close()}
});

for (const encrypted of [false,true]) {
  test(`MODULE-011 calendar creates and reopens daily notes in a ${encrypted ? 'KDBX' : 'clear'} vault`,async ({page},info)=>{
    await page.goto('./?module=ardoisix');
    await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
    if (encrypted) {
      await page.getByLabel('Chiffré',{exact:true}).check();
      await page.getByLabel('Mot de passe',{exact:true}).fill('Exemple synthétique');
      await page.getByLabel('Confirmer le mot de passe').fill('Exemple synthétique');
    }
    await page.getByRole('button',{name:'Créer le carnet'}).click();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    const start=ui.getByRole('navigation',{name:'Aucune note ouverte'});
    await expect(start.locator('.ardoisix-start-choice')).toHaveCount(encrypted ? 5 : 7);
    const calendar=ui.locator('.ardoisix-calendar');
    await expect(calendar.locator('.daily-head')).toHaveCSS('flex-wrap','wrap');
    await expect(calendar.locator('.daily-grid')).toHaveCSS('display','grid');
    await expect(calendar.locator('[aria-current=date]')).toBeEnabled();
    await expect(ui.locator('.ardoisix-ribbon [data-ribbon=today]')).toBeVisible();
    await calendar.getByRole('button',{name:'Calendrier des événements'}).click();
    await expect(ui.locator('dialog.ardoisix-events .calendar-view')).toBeVisible();
    await expect(ui.locator('dialog.ardoisix-events .calendar-sync')).toHaveCount(0);
    await ui.getByRole('button',{name:'Fermer le calendrier'}).click();
    const gear=calendar.getByRole('button',{name:'Réglages des notes du jour'});
    await gear.click();
    await calendar.getByLabel('Dossier',{exact:true}).fill('Journal');
    await calendar.getByLabel('Dossier',{exact:true}).press('Tab');
    await gear.click();
    const day=calendar.locator('.daily-day[data-day$="-08"]');
    const key=await day.getAttribute('data-day');
    await day.click();
    await expect(day).toHaveClass(/has-note/);
    await expect(ui.locator('.note-file-title:visible')).toContainText(key!);
    await ui.locator('[data-mode=code]').click();
    const source=ui.locator('.note-source:visible');
    await expect(source).toHaveValue(new RegExp('date: '+key));
    const text=await source.inputValue()+'\nObservation enregistrée.\n';
    await source.fill(text);
    await ui.locator('#save').click();
    await calendar.locator('.daily-day[data-day$="-09"]').click();
    await day.click();
    await expect(source).toHaveValue(text);
    const files=await day.evaluate(()=>(globalThis as unknown as {ardoisixShell:{notes():string[]}}).ardoisixShell.notes());
    expect(files.filter((path:string)=>path.includes(key!))).toEqual(['Journal/'+key!.slice(0,4)+'/'+key!.slice(5,7)+'/'+key+'.md']);
    await expect(calendar.locator('.daily-actions svg')).toHaveCount(2);
    await page.setViewportSize({width:1440,height:900});
    await page.emulateMedia({colorScheme:'dark'});
    await calendar.screenshot({path:info.outputPath('calendrier-web.png')});
    await ui.locator('#settings-open, #settings, [data-ribbon=settings]').last().click();
    const settings=ui.getByRole('dialog',{name:'Paramètres',exact:true});
    await expect(settings.locator('.ardoisix-settings-nav')).toBeVisible();
    await settings.screenshot({path:info.outputPath('parametres-web.png')});
  });
}

for (const [label,view] of [['Nouvelle base','.ardoisix-base-table'],['Nouveau canevas','.canvas-view']] as const) {
  test(`MODULE-011 start opens the real ${label} view`,async ({page})=>{
    await page.goto('./?module=ardoisix');
    await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
    await page.getByRole('button',{name:'Créer le carnet'}).click();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.getByRole('navigation',{name:'Aucune note ouverte'}).getByRole('button',{name:label}).click();
    await expect(ui.locator(view)).toBeVisible();
  });
}

test('MODULE-012 phone opens the shared editor and can return from simple mode to the same note', async ({browser},info)=>{
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:393,height:873},colorScheme:'dark'});
  try {
    const page=await context.newPage();
    await page.goto('http://localhost:4173/?module=ardoisix');
    await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
    await page.getByRole('button',{name:'Créer le carnet'}).tap();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    const menu=ui.getByRole('button',{name:'Menu',exact:true});
    await expect(menu).toBeVisible({timeout:4000});
    await ui.locator('.ardoisix-start-choice').filter({hasText:'Nouvelle note'}).tap();
    await ui.getByLabel('Titre de la note').fill('Observation');
    await ui.locator('#create-note').tap();
    await ui.locator('.ardoisix-phone-tabs').tap();
    await expect(ui.getByRole('dialog',{name:'Onglets ouverts'})).toContainText('Observation');
    await ui.locator('.ardoisix-phone-tab-open').tap();
    await menu.tap();
    await ui.getByRole('button',{name:'Actions du coffre',exact:true}).tap();
    await page.getByRole('button',{name:'Éditeur Markdown simple'}).tap();
    const simple=page.getByRole('textbox',{name:'Texte Markdown'});
    await simple.fill('# Observation\n\nUne ligne à conserver.');
    const back=page.getByRole('button',{name:'Revenir au carnet complet'});
    await back.tap();
    await expect(simple).toHaveValue(/ligne à conserver/);
    await page.getByRole('button',{name:'Enregistrer',exact:true}).tap();
    await back.tap();
    await expect(ui.locator('.ProseMirror:visible')).toContainText('Une ligne à conserver.');
    await expect(ui.locator('.ardoisix-phone-tabs')).toHaveText('1');
    await expect(page.locator('.aw-top')).toBeHidden();
    await expect(menu).toBeVisible();
    await page.screenshot({path:info.outputPath('pixel-carnet.png')});
  } finally {await context.close()}
});

test('MODULE-012 phone opens the citing note from a YAML wikilink and finds an unlinked mention', async ({page},info)=>{
  await page.setViewportSize({width:393,height:873});
  await page.emulateMedia({colorScheme:'dark'});
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.getByRole('button',{name:'Menu',exact:true}).waitFor();
  await ui.locator('#notebook').evaluate(async()=>{
    type Host=import('@progressive-web-office/ardoisix-web').WorkspaceHost;
    const {host,sync,open}=(globalThis as unknown as {ardoisixShell:{host:Host;sync():Promise<void>;open(path:string):Promise<boolean>}}).ardoisixShell;
    for (const [title,source] of [['Lune','Une observation.'],['Journal','---\ntype: "[[Lune]]"\n---\n\nUne nuit claire.'],['Carnet','La Lune est visible.']] as const) {
      const result=await host.create(title);
      if(result.kind!=='created') throw new Error('Fixture creation failed');
      const written=await host.write({noteId:result.noteId,baseRevision:result.revision,source});
      if(written.kind!=='saved') throw new Error('Fixture write failed');
    }
    await sync();
    await open('Lune.md');
  });
  const links=ui.getByRole('region',{name:'Liens entrants de la note'});
  await expect(links.getByText('Liens entrants (1)',{exact:true})).toBeVisible();
  await expect(links.locator('mark')).toHaveText('[[Lune]]');
  await page.screenshot({path:info.outputPath('pixel-liens.png')});
  await links.getByText('Mentions non liées',{exact:true}).click();
  await expect(links.getByRole('button',{name:'Carnet',exact:true})).toBeVisible();
  await links.getByRole('button',{name:'Journal',exact:true}).click();
  await expect(ui.locator('#path')).toHaveText('Journal');
});

test('MODULE-013 a fresh host never mounts the preceding cached phone shell',async({page})=>{
  const stale:string[]=[];
  for(const path of ['/ardoisix-shell/index.html','/ardoisix-shell/browser-entry.js','/embed.js']) {
    await page.route(url=>url.pathname===path,route=>{
      stale.push(path);
      return route.fulfill({contentType:path.endsWith('.html')?'text/html':'text/javascript',body:'/* obsolete notebook */'});
    });
  }
  await page.setViewportSize({width:393,height:873});
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Deux versions');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await expect(ui.getByRole('button',{name:'Menu',exact:true})).toBeVisible();
  expect(stale).toEqual([]);
});

test('MODULE-014 manage a named vault from In this browser and restore an independent backup',async({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atlas');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await expect(page.locator('iframe')).toBeVisible();
  await page.goto('./');
  await page.locator('.browser-docs.card').click();
  const row=page.locator('.browser-vaults li').filter({has:page.getByRole('link',{name:'Atlas',exact:true})});
  await row.getByText('Actions',{exact:true}).click();
  await row.getByRole('button',{name:'Rename'}).click();
  await page.getByRole('dialog').last().getByRole('textbox').fill('Sciences');
  await page.getByRole('button',{name:'OK',exact:true}).click();
  const changed=page.locator('.browser-vaults li').filter({has:page.getByRole('link',{name:'Sciences',exact:true})});
  await changed.getByText('Actions',{exact:true}).click();
  const download=page.waitForEvent('download');
  await changed.getByRole('button',{name:'Export backup'}).click();
  const path=await (await download).path();
  const data=await readFile(path!);
  await page.getByRole('button',{name:'Import a vault'}).click();
  const form=page.getByRole('dialog').last();
  await form.locator('input[type=file]').setInputFiles({name:'Sciences.ardoisix.json',mimeType:'application/json',buffer:data});
  await form.getByLabel('New vault name').fill('Copy');
  await form.getByRole('button',{name:'Import a vault'}).click();
  await expect(page.getByRole('link',{name:'Copy',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Sciences',exact:true})).toBeVisible();
});

test('MODULE-015 file sync persists a real file, receives a change and refuses concurrent edits',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>{
      const root=await navigator.storage.getDirectory();
      return root.getFileHandle('Local.ardoisix.json',{create:true});
    }});
  });
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Local');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await expect(page.locator('iframe')).toBeVisible();
  await page.goto('./?view=vaults');
  const dialog=page.locator('.browser-docs-dialog');
  const exchange=async()=>{
    await dialog.locator('li').filter({has:page.getByRole('link',{name:'Local',exact:true})}).getByText('Actions',{exact:true}).click();
    await dialog.getByRole('button',{name:'Synchronise',exact:true}).click();
    await page.getByRole('dialog').last().getByRole('button',{name:'OK',exact:true}).click();
  };
  await exchange();
  await page.getByRole('dialog').last().getByRole('button',{name:'Synchronise',exact:true}).click();
  await expect(page.getByText('The selected destination has been updated.')).toBeVisible();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  const setFile=async(source:string)=>page.evaluate(async text=>{
    const file=await (await navigator.storage.getDirectory()).getFileHandle('Local.ardoisix.json');
    const data=JSON.parse(await (await file.getFile()).text());
    data.files=[{path:'Test.md',source:text}];
    const writer=await file.createWritable();await writer.write(JSON.stringify(data));await writer.close();
  },source);
  await setFile('Remote A');
  await exchange();
  await page.getByRole('dialog').last().getByRole('button',{name:'Synchronise',exact:true}).click();
  await expect(page.getByText(/The local vault has been updated/)).toBeVisible();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.goto('./?module=ardoisix');
  // Rename changes the local generation without touching the file.
  await page.goto('./?view=vaults');
  await dialog.getByText('Actions',{exact:true}).click();
  await dialog.getByRole('button',{name:'Rename',exact:true}).click();
  await page.getByRole('dialog').last().getByRole('textbox').fill('Edited');
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  await setFile('Remote B');
  await dialog.getByText('Actions',{exact:true}).click();
  await dialog.getByRole('button',{name:'Synchronise',exact:true}).click();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  await expect(dialog.getByText(/Operation refused/)).toBeVisible();
});

test('MODULE-015 verifies the downloaded mobile file before recording a synchronisation',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:undefined}));
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Pixel');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await expect(page.locator('iframe')).toBeVisible();
  await page.goto('./?view=vaults');
  await page.getByText('Actions',{exact:true}).click();
  await page.getByRole('button',{name:'Synchronise',exact:true}).click();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  await page.getByRole('dialog').last().getByRole('button',{name:'A file on this device'}).click();
  const download=page.waitForEvent('download');
  await page.getByRole('dialog').last().getByRole('button',{name:'Synchronise'}).click();
  const data=await readFile((await (await download).path())!);
  const verify=page.getByRole('dialog',{name:'Verify the saved file'});
  await verify.locator('input[type=file]').setInputFiles({name:'Pixel.ardoisix.json',mimeType:'application/json',buffer:data});
  await verify.getByRole('button',{name:'Verify the saved file'}).click();
  await expect(page.getByText('The selected destination has been updated.')).toBeVisible();
});
test('MODULE-015 GitHub sync sends the selected clear vault only after consent and checks expected head',async({page})=>{
  const head='a'.repeat(40), tree='b'.repeat(40);
  const commits:{path:string;body:string;head:string}[]=[];
  await page.route('https://api.github.com/**',async route=>{
    const url=new URL(route.request().url());
    let json:unknown;
    if(url.pathname==='/graphql'){
      const input=route.request().postDataJSON().variables.input;
      const file=input.fileChanges.additions[0];
      commits.push({path:file.path,body:Buffer.from(file.contents,'base64').toString('utf8'),head:input.expectedHeadOid});
      json={data:{createCommitOnBranch:{commit:{oid:'c'.repeat(40)}}}};
    }else if(url.pathname.endsWith('/git/ref/heads/main'))json={object:{type:'commit',sha:head}};
    else if(url.pathname.endsWith('/git/commits/'+head))json={tree:{sha:tree}};
    else if(url.pathname.endsWith('/git/trees/'+tree))json={tree:[],truncated:false};
    else throw Error('Unexpected request '+url.pathname);
    await route.fulfill({json});
  });
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Git');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await expect(page.locator('iframe')).toBeVisible();
  await page.goto('./?view=vaults');
  await page.getByText('Actions',{exact:true}).click();
  await page.getByRole('button',{name:'Synchronise',exact:true}).click();
  await page.getByLabel('GitHub',{exact:true}).check();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  const form=page.getByRole('dialog').last();
  await form.getByLabel('Repository (owner/repository)').fill('example/fixtures');
  await form.getByLabel(/Access token/).fill('synthetic');
  await form.getByRole('button',{name:'Choose a GitHub backup file'}).click();
  await expect(page.getByText(/Send “Git” unencrypted/)).toBeVisible();
  expect(commits).toHaveLength(0);
  await page.getByRole('dialog').last().getByRole('button',{name:'Synchronise'}).click();
  await expect(page.getByText('The selected destination has been updated.')).toBeVisible();
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({path:'Git.ardoisix.json',head});
  expect(JSON.parse(commits[0]!.body)).toEqual({format:'ardoisix/clear-backup/1',name:'Git',files:[]});
});

test('MODULE-014 restores a KDBX and deletes the locked copy only after its exact name is entered',async({page})=>{
  await page.goto('./?view=vaults');
  await page.getByRole('button',{name:'Import a vault',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Import a vault'});
  const fixture='node_modules/@progressive-web-office/ardoisix-web/tests/fixtures/native-return.kdbx';
  await form.locator('input[type=file]').setInputFiles(fixture);
  await form.getByLabel('New vault name').fill('Orbit locked');
  await form.getByRole('button',{name:'Import a vault'}).click();
  const unlock=page.getByRole('dialog',{name:'Unlock the backup'});
  await unlock.getByLabel('Vault password').fill('Ardoisix test 2026');
  await unlock.getByRole('button',{name:'Unlock the backup'}).click();
  const row=page.locator('.browser-vaults li').filter({has:page.getByRole('link',{name:'Orbit locked',exact:true})});
  await row.getByText('Actions',{exact:true}).click();
  const download=page.waitForEvent('download');
  await row.getByRole('button',{name:'Export backup'}).click();
  expect(await readFile((await (await download).path())!)).toEqual(await readFile(fixture));
  for (const answer of ['Orbit','Orbit locked']) {
    await row.getByText('Actions',{exact:true}).click();
    await row.getByRole('button',{name:'Delete',exact:true}).click();
    const confirmation=page.getByRole('dialog').last();
    await confirmation.getByRole('textbox').fill(answer);
    await confirmation.getByRole('button',{name:'Delete',exact:true}).click();
    if(answer==='Orbit')await expect(row).toBeVisible();
  }
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Documents',exact:true})).toBeVisible();
});

test('MODULE-016 shared format bar edits a note and keeps the selected local picture after reopening',async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Figures');
  await ui.locator('#create-note').click();
  const bar=ui.getByRole('toolbar',{name:'Barre de mise en forme',exact:true});
  await expect(bar).toBeVisible({timeout:4000});
  // The shared toolbar now starts with a compact selection of tools.
  await ui.locator('#view .doc-editor .ProseMirror').press('ControlOrMeta+,');
  const settings = ui.getByRole('dialog', {name: 'Paramètres', exact: true});
  await settings.locator('nav').getByText('Éditeur', {exact: true}).click();
  for (const name of ['Insérer une image', 'Effacer la mise en forme', 'Ligne de séparation', 'Rechercher dans la note']) {
    await settings.getByRole('checkbox', {name, exact: true}).check();
  }
  await settings.getByRole('button', {name: 'Fermer les paramètres'}).click();
  for(const name of ['Barré','Lien vers une note [[ ]]','Équation','Croquis à main levée','Insérer une image','Code en ligne','Insérer un lien','Insérer un tableau','Effacer la mise en forme','Insérer une ligne horizontale','Rechercher et remplacer'])
    await expect(bar.getByRole('button',{name,exact:true})).toBeVisible();
  await ui.getByRole('button',{name:'Actions de la note',exact:true}).click();
  await expect(ui.getByRole('menuitemradio',{name:'Mode lecture'})).toBeVisible();
  await page.keyboard.press('Escape');
  const editor=ui.locator('.ProseMirror[contenteditable=true]').first();
  await editor.click();
  await bar.getByRole('button',{name:'Barré',exact:true}).click();
  await page.keyboard.type('Mars');
  await expect(editor.locator('s,del')).toContainText('Mars');
  const picker=page.waitForEvent('filechooser');
  await bar.getByRole('button',{name:'Insérer une image',exact:true}).click();
  await (await picker).setFiles({name:'pixel.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=','base64')});
  await expect(editor.locator('img[data-resource]')).toHaveJSProperty('naturalWidth',1);
  await page.keyboard.press('Escape');
  await ui.locator('#save').click();
  await page.reload();
  await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
  await ui.locator('#tree button.fs-file').filter({hasText:'Figures'}).click();
  await ui.locator('#note-modes [data-mode=reading]').click();
  await expect(ui.locator('.note-reading img')).toHaveJSProperty('naturalWidth',1);
  await ui.locator('#note-modes [data-mode=code]').click();
  await expect(ui.locator('textarea.note-source')).toHaveValue(/data:image\/png;base64,/);
});

for(const place of ['note','fichier']) test(`MODULE-019 freehand capture in ${place} keeps two recorded strokes and replays after reload`,async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Croquis');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Trajectoire');
  await ui.locator('#create-note').click();
  const pen=ui.getByRole('button',{name:'Croquis à main levée',exact:true});
  await pen.click();
  const dialog=ui.locator('dialog.draw-dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ui.locator('.ardoisix-drawing-preview')).toHaveCount(0);
  await ui.getByRole('button',{name:'Où mettre ce croquis'}).click();
  await ui.getByRole('menuitem',{name:place==='note'?'Croquis dans la note':'Croquis dans un fichier'}).click();
  const stage=await dialog.locator('.draw-stage').boundingBox();
  if (!stage) throw Error('Missing drawing surface');
  for(const offset of [0,50]) {
    await page.mouse.move(stage.x+30,stage.y+30+offset);
    await page.mouse.down();
    await page.mouse.move(stage.x+80,stage.y+55+offset,{steps:8});
    await page.mouse.up();
    if (!offset) await page.waitForTimeout(300);
  }
  await dialog.locator('.draw-sketch-close').click();
  await expect(ui.getByRole('button',{name:'Lire le tracé'})).toBeVisible();
  await ui.locator('#save').click();
  await page.reload();
  await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
  await ui.locator('#tree button.fs-file').filter({hasText:'Trajectoire'}).click();
  await ui.locator('#note-modes [data-mode=reading]').click();
  await ui.getByRole('button',{name:'Lire le tracé'}).click();
  if (place === 'fichier') {
    await expect(ui.getByRole('slider', {name: 'Position du tracé'})).toBeEnabled();
    await expect(ui.locator('.inkcommons-replay-time')).toHaveAttribute('aria-label', /, Temps enregistré$/);
  } else {
    await expect(ui.getByText('Temps enregistré', {exact: true})).toBeVisible();
  }
  await ui.locator('#note-modes [data-mode=code]').click();
  const source=await ui.locator('textarea.note-source').inputValue();
  if (place==='note') {
    expect(source).toContain('```inkml');
    expect(source.match(/<trace[\s>]/g)).toHaveLength(2);
  } else expect(source).toMatch(/\[Croquis\]\(Dessins\/Croquis-[a-f0-9-]+\.inkml\)/);

});

test('MODULE-016 a sketch with a rectangle is kept as an editable separate SVG in a clear vault',async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Dessins');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Plan');
  await ui.locator('#create-note').click();
  await ui.getByRole('button',{name:'Où mettre ce croquis'}).click();
  await ui.getByRole('menuitem',{name:'Croquis dans un fichier'}).click();
  const dialog=ui.locator('dialog.draw-dialog');
  const box=await dialog.locator('.draw-stage').boundingBox();
  if (!box) throw Error('Missing drawing surface');
  await page.mouse.move(box.x+50,box.y+50);
  await page.mouse.down();
  await page.mouse.move(box.x+110,box.y+110,{steps:8});
  await page.mouse.up();
  await dialog.getByRole('button',{name:'Plus d’outils'}).click();
  await dialog.getByRole('button',{name:'Rectangle',exact:true}).first().click();
  const expanded=await dialog.locator('.draw-stage').boundingBox();
  if (!expanded) throw Error('Missing expanded drawing surface');
  await page.mouse.move(expanded.x+160,expanded.y+110);
  await page.mouse.down();
  await page.mouse.move(expanded.x+210,expanded.y+150,{steps:4});
  await page.mouse.up();
  const close=dialog.locator('.draw-sketch-close');
  await (await close.isVisible() ? close : dialog.locator('.dialog-actions button.primary')).click();
  await expect(ui.locator('.ProseMirror a[href$=".svg"]')).toHaveText('Schéma');
  await expect(ui.locator('.ardoisix-drawing-preview img')).toHaveJSProperty('complete',true);
  await expect.poll(()=>ui.locator('.ardoisix-drawing-preview img').evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await ui.locator('#save').click();
  await page.reload();
  await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
  await ui.locator('#tree button.fs-file').filter({hasText:'Plan.md'}).click();
  await ui.locator('#note-modes [data-mode=reading]').click();
  await expect.poll(()=>ui.locator('.note-reading .ardoisix-drawing-preview img').evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(ui.locator('.note-reading a[href$=".svg"]')).toBeHidden();
  await ui.getByRole('button',{name:'Actions du dessin',exact:true}).click();
  await ui.getByRole('dialog',{name:'Actions du dessin'}).getByRole('button',{name:'Ouvrir',exact:true}).click();
  await expect(ui.getByRole('button',{name:'Modifier le schéma'})).toBeVisible();
  await ui.getByRole('button',{name:'Modifier le schéma'}).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await ui.locator('#note-modes [data-mode=code]').click();
  const source=await ui.locator('textarea.note-source').inputValue();
  expect(source).toContain('<metadata');
  expect(source).toContain('<rect');
});

test('MODULE-016 encrypted phone note retains an imported InkML source and exposes inline storage only',async ({browser})=>{
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:393,height:860}});
  try {
    const page=await context.newPage();
    await page.goto('http://localhost:4173/?module=ardoisix');
    await page.getByLabel('Nom du coffre',{exact:true}).fill('Terrain privé');
    await page.getByLabel('Chiffré',{exact:true}).check();
    await page.getByLabel('Mot de passe',{exact:true}).fill('synthetic-ink-fixture');
    await page.getByLabel('Confirmer le mot de passe').fill('synthetic-ink-fixture');
    await page.getByRole('button',{name:'Créer le carnet'}).tap();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.locator('.ardoisix-start-choice').filter({hasText:'Nouvelle note'}).tap();
    await ui.getByLabel('Titre de la note').fill('Trace');
    await ui.locator('#create-note').tap();
    await expect(ui.getByRole('button',{name:'Où mettre ce croquis'})).toHaveCount(0);
    // Shrink the viewport as the phone keyboard would when editing the note.
    await ui.locator('#view .doc-editor .ProseMirror').tap();
    await page.setViewportSize({width: 393, height: 530});
    await ui.getByRole('toolbar', {name: 'Saisie sur téléphone'}).getByRole('button', {name: 'Insérer', exact: true}).tap();
    const choose=page.waitForEvent('filechooser');
    await ui.getByRole('menuitem', {name: 'Insérer une image'}).tap();
    await page.setViewportSize({width: 393, height: 860});
    const xml='<ink xmlns="http://www.w3.org/2003/InkML"><annotation type="description">Calque original</annotation><trace xml:id="t1">0 0,10 10</trace></ink>';
    await (await choose).setFiles({name:'exemple.inkml',mimeType:'application/inkml+xml',buffer:Buffer.from(xml)});
    await expect(ui.locator('.ardoisix-drawing-preview img')).toBeVisible();
    await ui.locator('#save').tap();
    await expect(ui.locator('#status')).toHaveText('Enregistré dans le coffre');
    await page.reload();
    await page.getByLabel('Mot de passe',{exact:true}).fill('synthetic-ink-fixture');
    await page.getByRole('button',{name:'Ouvrir le carnet'}).tap();
    await openPhoneSide(ui,'left');
    await ui.locator('#tree button.fs-file').filter({hasText:'Trace.md'}).tap();
    await ui.locator('#note-modes [data-mode=code]').tap();
    await expect(ui.locator('textarea.note-source')).toHaveValue(new RegExp('Calque original.*xml:id="t1"'));
  } finally {await context.close();}
});

async function createMarkdownNote(ui: FrameLocator, title: string, source: string) {
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill(title);
  await ui.locator('#create-note').click();
  await ui.locator('#note-modes [data-mode=code]').click();
  await ui.getByRole('textbox', {name: 'Code Markdown de la note'}).fill(source);
  await ui.locator('#save').click();
  await expect(ui.locator('#status')).toHaveText('Enregistré dans le coffre');
  await ui.locator('#note-modes [data-mode=visual]').click();
}

test('MODULE-029 navigates the outline in visual, Markdown and reading modes', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Cours');
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  const markdown = '## Début\n\n' + 'Un paragraphe.\n\n'.repeat(60) + '### Fin\n';
  await createMarkdownNote(ui, 'Plan', markdown);
  await ui.locator('summary[aria-label="Panneaux"]').click();
  await ui.locator('.browser-panel-picker').getByRole('button', {name: 'Plan de la note'}).click();
  const headings = ui.locator('#ardoisix-outline').getByRole('button');
  await expect(headings).toHaveText(['Début', 'Fin']);
  await headings.last().click();
  await expect(ui.locator('#view .ProseMirror h3')).toBeInViewport();
  await ui.locator('#note-modes [data-mode=code]').click();
  const source = ui.locator('#view textarea.note-source');
  await source.fill(markdown + '\n## Conclusion\n');
  await expect(headings).toHaveText(['Début', 'Fin', 'Conclusion']);
  await headings.nth(1).click();
  await expect(source).toBeFocused();
  await expect(source).toHaveJSProperty('selectionStart', markdown.indexOf('### Fin'));
  await ui.locator('#note-modes [data-mode=reading]').click();
  const end = ui.locator('.note-reading h2', {hasText: 'Conclusion'});
  await expect(end).toBeVisible();
  await headings.last().click();
  await expect(end).toBeInViewport();
});

test('MODULE-025 inserts a vault template without replacing the note’s own properties', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Cours');
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await createMarkdownNote(ui, 'Modèle', '---\ntype: cours\nsalle: B\n---\n## {{title}}\n');
  await createMarkdownNote(ui, 'Optique', '---\nsalle: A\n---\nIntroduction.\n');
  await ui.locator('#view .doc-editor .ProseMirror').click();
  await page.keyboard.press('ControlOrMeta+End');
  await ui.getByRole('button', {name: 'Actions de la note', exact: true}).click();
  await ui.getByRole('menuitem', {name: /Insérer un modèle/}).click();
  await ui.getByRole('dialog', {name: 'Insérer un modèle'}).getByRole('option', {name: /Modèle/}).click();
  await expect(ui.locator('#view .doc-editor .ProseMirror h2')).toHaveText('Optique');
  await expect(ui.getByRole('combobox', {name: 'type', exact: true})).toHaveValue('cours');
  await expect(ui.getByRole('combobox', {name: 'salle', exact: true})).toHaveValue('A');
});

test('MODULE-026 opens a saved note from a property value in the vault panel', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Bibliothèque');
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await createMarkdownNote(ui, 'Optique', '---\ntype: cours\n---\nLumière.\n');
  await createMarkdownNote(ui, 'Pendule', '---\ntype: exercice\n---\nPériode.\n');
  await ui.locator('summary[aria-label="Panneaux"]').click();
  await ui.locator('.browser-panel-picker').getByRole('button', {name: /Toutes les propriétés/}).click();
  const panel = ui.locator('section[aria-label="Toutes les propriétés"]');
  await panel.getByRole('button', {name: /^type/}).click();
  await panel.getByRole('button', {name: /^cours/}).click();
  await panel.getByRole('button', {name: /Optique/}).click();
  await expect(ui.locator('.note-file-title')).toHaveText('Optique');
  await expect(ui.locator('#view .doc-editor .ProseMirror')).toContainText('Lumière.');
});

test('MODULE-026 / PLT-004 loads the shared property engine from the offline cache', async ({page, context}) => {
  test.setTimeout(60_000);
  await page.goto('./');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  const loaded: string[] = [];
  page.on('response', response => {
    if (response.fromServiceWorker() && /\/base-view-[\w-]+\.wasm$/.test(response.url())) loaded.push(response.url());
  });
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Hors ligne');
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await expect(ui.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /connect-src 'none';/);
  await createMarkdownNote(ui, 'Atelier', '---\nprojet: &s Optique\nsujet: *s\n---\nMesures.\n');
  await ui.locator('summary[aria-label="Panneaux"]').click();
  await ui.locator('.browser-panel-picker').getByRole('button', {name: /Toutes les propriétés/}).click();
  const panel = ui.locator('section[aria-label="Toutes les propriétés"]');
  await panel.getByRole('button', {name: /^sujet/}).click();
  await expect(panel.getByRole('button', {name: /^Optique/})).toBeVisible();
  expect(loaded).toHaveLength(1);
});

test('MODULE-027 reopens recent notes in edit order in an encrypted browser vault', async ({page}) => {
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Privé');
  await page.getByLabel('Chiffré', {exact: true}).check();
  const password = 'synthetic-recent-notes';
  await page.getByLabel('Mot de passe', {exact: true}).fill(password);
  await page.getByLabel('Confirmer le mot de passe').fill(password);
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await createMarkdownNote(ui, 'Alpha', 'Premier texte.\n');
  await createMarkdownNote(ui, 'Beta', 'Deuxième texte.\n');
  await page.reload();
  await page.getByLabel('Mot de passe', {exact: true}).fill(password);
  await page.getByRole('button', {name: 'Ouvrir le carnet'}).click();
  await ui.getByRole('button', {name: 'Ouvrir un onglet'}).click();
  await expect(ui.locator('.ardoisix-recent-heading').first()).toHaveText('Modifiées récemment');
  const notes = ui.locator('.note-tabs-options > button');
  await expect(notes).toHaveText(['Beta.md', 'Alpha.md']);
  await notes.first().click();
  await expect(ui.locator('#view .doc-editor .ProseMirror')).toContainText('Deuxième texte.');
  await ui.locator('#tree button.fs-file').filter({hasText: 'Alpha.md'}).click();
  await ui.locator('#view .doc-editor .ProseMirror').press('ControlOrMeta+End');
  await page.keyboard.type(' Suite.');
  await ui.locator('#save').click();
  await expect(ui.locator('#status')).toHaveText('Enregistré dans le coffre');
  await ui.getByRole('button', {name: 'Ouvrir un onglet'}).click();
  await expect(notes).toHaveText(['Alpha.md', 'Beta.md']);
});

test('MODULE-028 / PLT-004 renders opt-in ManyUI tags with the notebook offline', async ({page, context}) => {
  test.setTimeout(60_000);
  await page.goto('./');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre', {exact: true}).fill('Recherche');
  await page.getByRole('button', {name: 'Créer le carnet'}).click();
  const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await createMarkdownNote(ui, 'Spectre', 'Mesures #optique.\n');
  await expect(ui.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /connect-src 'none';/);
  await ui.locator('summary[aria-label="Panneaux"]').click();
  await ui.locator('.browser-panel-picker').getByRole('button', {name: /Mots-clés/}).click();
  const tags = ui.locator('section[aria-label="Mots-clés"]');
  await expect(tags.locator('.ardoisix-vault-name')).toHaveText('#optique');
  await ui.locator('#view .doc-editor .ProseMirror').press('ControlOrMeta+,');
  const settings = ui.getByRole('dialog', {name: 'Paramètres', exact: true});
  await settings.locator('nav').getByText('Mots-clés', {exact: true}).click();
  await settings.getByRole('switch', {name: 'Panneaux ManyUI (expérimental)'}).check();
  await settings.getByRole('button', {name: 'Fermer les paramètres'}).click();
  const grid = tags.getByRole('treegrid');
  await grid.getByText('#optique', {exact: true}).click();
  await expect(grid).toContainText('Spectre');
});
