import {test,expect} from '@playwright/test';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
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
