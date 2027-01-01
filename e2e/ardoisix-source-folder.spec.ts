import {test,expect} from '@playwright/test';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('MODULE-021 a folder import decodes a Unicode-relative image in the notebook and retains the authored reference',async ({page})=>{
  const dir=await mkdtemp(join(tmpdir(),'notebook-folder-'));
  const name='Découverte';
  const picture=join(dir,'image',name.normalize('NFD'));
  const markdown='![Ciel](image/Découverte/Ciel.png)\n\n'+String.raw`![Autre](image\Découverte\Ciel.png)`;
  try {
    await mkdir(picture,{recursive:true});
    await writeFile(join(picture,'Ciel.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'));
    await writeFile(join(dir,'Cours.md'),markdown);
    await writeFile(join(dir,'Programme.STU'),Buffer.from([255,0,254]));
    await page.goto('./?module=ardoisix');
    await page.getByText('Ouvrir un dossier de notes',{exact:true}).click();
    await page.locator('input[webkitdirectory]').setInputFiles(dir);
    await page.getByLabel('Nom de la copie locale').fill('Atelier');
    await page.getByRole('button',{name:'Importer le dossier'}).click();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.locator('#tree button.fs-file').filter({hasText:'Cours.md'}).click();
    const width=()=>ui.locator('#view .ProseMirror img[src^="blob:"]').evaluateAll(imgs=>imgs.map(img=>(img as HTMLImageElement).naturalWidth));
    await expect.poll(width).toEqual([1,1]);
    await page.reload();
    await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
    await ui.locator('#tree button.fs-file').filter({hasText:'Cours.md'}).click();
    await expect.poll(width).toEqual([1,1]);
    await ui.locator('#note-modes [data-mode=reading]').click();
    await expect.poll(()=>ui.locator('.note-reading img').first().evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(1);
    await ui.locator('#note-modes [data-mode=code]').click();
    await expect(ui.locator('textarea.note-source')).toHaveValue(markdown);
  } finally {await rm(dir,{recursive:true,force:true});}
});

for(const notebook of [false,true]) test('MODULE-021 directory drop opens '+(notebook?'the Ardoisix vault':'the PWO editor'),async({page})=>{
  await page.goto('./');
  await page.locator('.app').waitFor();
  await page.evaluate(()=>{
    const file=(name:string,bytes:BlobPart)=>({isDirectory:false,isFile:true,name,file:(ok:(f:File)=>void)=>ok(new File([bytes],name))});
    const dir=(name:string,entries:unknown[])=>({isDirectory:true,isFile:false,name,createReader:()=>{
      let read=false;
      return {readEntries(ok:(e:unknown[])=>void){ok(read?[]:entries);read=true;}};
    }});
    const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),v=>v.charCodeAt(0));
    const root=dir('Atelier',[file('Cours.md','# Cours\n\n'+String.raw`![Ciel](image\Découverte\Ciel.png)`),dir('image',[dir('Découverte'.normalize('NFD'),[file('Ciel.png',png)])])]);
    const e=new Event('drop',{bubbles:true,cancelable:true});
    Object.defineProperty(e,'dataTransfer',{value:{types:['Files'],files:[],items:[{kind:'file',webkitGetAsEntry:()=>root}]}});
    document.querySelector('.app')!.dispatchEvent(e);
  });
  const choice=page.getByRole('radiogroup');
  await choice.getByRole('radio',{name:notebook?/Ardoisix/:/PWO/}).check();
  await page.getByRole('button',{name:'OK',exact:true}).click();
  if (notebook) {
    await page.getByRole('button',{name:'OK',exact:true}).click();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.locator('#tree button.fs-file').filter({hasText:'Cours.md'}).click();
    await expect.poll(()=>ui.locator('.ProseMirror img[src^="blob:"]').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(1);
  } else {
    await expect.poll(()=>page.locator('.ProseMirror img[src^="blob:"]').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(1);
  }
});

test('MODULE-022 copies a note to a second vault and opens it after reload',async ({page})=>{
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Atelier');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
  await ui.locator('#new').click();
  await ui.getByLabel('Titre de la note').fill('Lune');
  await ui.locator('#create-note').click();
  await ui.locator('#view .ProseMirror').last().fill('Copie de contrôle');
  await ui.locator('#save').click();
  await expect(ui.locator('#status')).toContainText('Enregistré');
  await page.reload();
  await page.getByRole('button',{name:'Nouveau coffre'}).click();
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Archives');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  await ui.locator('#new').waitFor();
  await page.reload();
  await page.getByText('Copier des fichiers entre coffres',{exact:true}).click();
  await page.getByLabel('Coffre source').selectOption({label:'Atelier'});
  await page.getByLabel('Coffre de destination').selectOption({label:'Archives'});
  await page.getByRole('button',{name:'Choisir les fichiers'}).click();
  await page.getByLabel('Lune.md',{exact:true}).check();
  await page.getByRole('button',{name:'Vérifier la sélection'}).click();
  await page.getByRole('button',{name:'Confirmer la copie'}).click();
  await expect(page.getByText('1 fichier copié dans Archives.')).toBeVisible();
  await page.reload();
  await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
  await ui.locator('#tree button.fs-file').filter({hasText:'Lune.md'}).click();
  await expect(ui.locator('#view .ProseMirror').last()).toContainText('Copie de contrôle');
});

test('MODULE-023 / UI-023 touch and keyboard actions target one linked drawing and confirm file deletion',async ({browser})=>{
  const name='Dessin 2026-12-15 092331.inkml';
  const address=encodeURIComponent(name);
  const source='Avant\n\n[Ma légende]('+address+')\n\nMilieu\n\n[Croquis]('+address+')\n\nAprès';
  const ctx=await browser.newContext({colorScheme:'dark',hasTouch:true,viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});
  try {
    const page=await ctx.newPage();
    await page.goto('http://localhost:4173/?module=ardoisix');
    await page.getByRole('button',{name:'Créer le carnet'}).waitFor();
    await page.evaluate(async ({name,source})=>{
      const db=await new Promise<IDBDatabase>((resolve,reject)=>{
        const request=indexedDB.open('ardoisix-web-v1',1);
        request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
      });
      const transaction=db.transaction('notebook','readwrite');
      const table=transaction.objectStore('notebook');
      table.put([{id:'synthetic',kind:'clear',name:'Dessins'}],'catalogue');
      table.put({generation:'r1',records:[
        {path:'Note.md',noteId:'origin',revision:'r1',source},
        {path:name,noteId:'drawing',revision:'r1',source:'<ink xmlns="http://www.w3.org/2003/InkML"><trace>0 0,10 10</trace></ink>'}
      ]},'synthetic');
      await new Promise<void>((ok,fail)=>{transaction.oncomplete=()=>ok();transaction.onabort=()=>fail(transaction.error);});
      db.close();
    },{name,source});
    await page.reload();
    await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
    const ui=page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await expect(ui.locator('.note-file-title')).toHaveText('Note');
    const widgets = ui.locator('.ardoisix-linked-drawing .inkcommons-widget');
    const drawing = widgets.locator('summary[aria-label="Actions du dessin"]');
    await expect(drawing).toHaveCount(2);
    // Sample the composited preview. CSS filters on the page and the image
    // can otherwise make black ink disappear even when image decoding succeeds.
    const picture = await widgets.first().locator('.inkcommons-picture svg').screenshot();
    const paper=await page.evaluate(async png=>{
      const image=new Image();
      image.src='data:image/png;base64,'+png;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d')!;
      ctx.drawImage(image,0,0);
      const rgba=ctx.getImageData(0,0,image.width,image.height).data;
      let white=0;
      for(let i=0;i<rgba.length;i+=4) if (Math.min(rgba[i]!,rgba[i+1]!,rgba[i+2]!)>230) white++;
      return white/(rgba.length/4);
    },picture.toString('base64'));
    expect(paper).toBeGreaterThan(0.5);
    await expect(ui.locator('.ProseMirror a:visible').filter({hasText:'Croquis'})).toHaveCount(0);
    await expect(ui.getByRole('link',{name:'Ma légende'})).toBeVisible();
    await drawing.last().tap();
    const panel = widgets.getByRole('menu');
    await panel.getByRole('menuitem', {name: 'Copier l’adresse'}).click();
    await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(address);
    await drawing.last().focus();
    await page.keyboard.press('Enter');
    await panel.getByRole('menuitem', {name: 'Retirer de la note', exact: true}).click();
    await expect(drawing).toHaveCount(1);
    await expect(ui.getByRole('link',{name:'Ma légende'})).toBeVisible();
    await expect(ui.locator('.ProseMirror')).toContainText('Milieu');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(drawing).toHaveCount(2);
    const removeFile = panel.getByRole('menuitem', {name: 'Retirer de la note et supprimer le fichier'});
    const confirm = ui.getByRole('dialog', {name: 'Supprimer le fichier'});
    await drawing.first().tap();
    await removeFile.click();
    await expect(confirm).toContainText(name);
    await confirm.getByRole('button', {name: 'Annuler'}).click();
    await expect(drawing).toHaveCount(2);
    await drawing.first().tap();
    await removeFile.click();
    await confirm.getByRole('button', {name: 'Supprimer le fichier'}).click();
    await expect(drawing).toHaveCount(0);
    await expect(ui.getByRole('link',{name:'Croquis',exact:true})).toBeVisible();
    // The confirmed action removes only the chosen reference along with the file.
    await expect(ui.getByRole('link', {name: 'Ma légende'})).toHaveCount(0);
    await ui.locator('#save').click();
    await expect(ui.locator('#status')).toHaveText('Enregistré dans le coffre');
    await page.reload();
    await page.getByRole('button',{name:'Ouvrir le carnet'}).click();
    await expect(ui.getByRole('link', {name: 'Croquis', exact: true})).toBeVisible();
    await expect(ui.getByRole('link', {name: 'Ma légende'})).toHaveCount(0);
    await expect(ui.locator('#tree button.fs-file').filter({hasText:name})).toHaveCount(0);
  } finally {await ctx.close();}
});

test('MODULE-024 opens relative media in the shared notebook or downloads the original bytes', async ({page}) => {
  const dir = await mkdtemp(join(tmpdir(), 'notebook-media-'));
  const mediaDir = join(dir, 'Médias'.normalize('NFD'));
  const bytes = Buffer.alloc(44 + 8000, 128);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(8000, 40);
  try {
    await mkdir(mediaDir);
    await writeFile(join(mediaDir, 'lune.wav'), bytes);
    await writeFile(join(dir, 'Cours.md'), '[Invalid](../lune.wav)\n\n[Accent](M%C3%A9dias/lune.wav)');
    await page.goto('./?module=ardoisix');
    await page.getByText('Ouvrir un dossier de notes', {exact:true}).click();
    await page.locator('input[webkitdirectory]').setInputFiles(dir);
    await page.getByLabel('Nom de la copie locale').fill('Observations');
    await page.getByRole('button', {name:'Importer le dossier'}).click();
    const ui = page.frameLocator('iframe[title="Espace de notes Ardoisix"]');
    await ui.locator('#tree button.fs-file').filter({hasText:'Cours.md'}).click();
    const editor = ui.locator('#view .ProseMirror');
    await editor.getByRole('link', {name:'Invalid'}).click();
    await expect(ui.locator('#status')).toContainText('Ouverture de la pièce jointe refusée');
    await expect(ui.locator('.link-bubble:visible')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(ui.locator('.link-bubble:visible')).toHaveCount(0);
    await expect(ui.getByRole('tab', {name:/Cours/})).toHaveAttribute('aria-selected', 'true');
    const link = editor.getByRole('link', {name:'Accent'});
    await link.click();
    const player = ui.locator('#view audio');
    await expect(player).toBeVisible();
    await expect.poll(() => player.evaluate(audio => (audio as HTMLAudioElement).duration)).toBe(1);
    await ui.locator('#note-tabs .note-tab-group').filter({hasText:'lune.wav'}).getByRole('button', {name:/Fermer/}).click();
    await expect(link).toBeVisible();
    await link.focus();
    await page.keyboard.press('ControlOrMeta+,');
    const settings = ui.getByRole('dialog', {name:'Paramètres', exact:true});
    await settings.getByRole('button', {name:'Fichiers et liens', exact:true}).click();
    await settings.locator('#ardoisix-setting-attachmentOpen').selectOption('download');
    await settings.getByRole('button', {name:'Fermer les paramètres'}).click();
    const downloading = page.waitForEvent('download');
    await link.click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('lune.wav');
    const saved = (await download.path())!;
    expect(await readFile(saved)).toEqual(bytes);
    await expect(ui.getByRole('tab', {name:/Cours/})).toHaveAttribute('aria-selected', 'true');
  } finally {
    await rm(dir, {recursive:true, force:true});
  }
});
