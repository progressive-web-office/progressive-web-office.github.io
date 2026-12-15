import { expect,test,type Browser,type Page } from '@playwright/test';
import { startRelay } from './nostr-relay';

async function device(browser:Browser,own:string,other:string,relay:string,text:string){
  const page=await (await browser.newContext()).newPage();
  await page.addInitScript(({own,other,relay})=>{
    if(!localStorage.getItem('pwo.devsync')){
      localStorage.setItem('pwo.devsync',JSON.stringify({device:own,name:own,understood:true,auto:false,
        peers:{[other]:{name:other,lastSeen:Date.now()}},pairing:{room:'synthetic-devices',secret:'synthetic-fixture-pairing-only',since:1}}));
      localStorage.setItem('pwo.collab.network',JSON.stringify({relays:[relay]}));
    }
  },{own,other,relay});
  await page.goto('./?module=ardoisix');
  await page.getByLabel('Nom du coffre',{exact:true}).fill('Orbit');
  await page.getByRole('button',{name:'Créer le carnet'}).click();
  const ui=page.frameLocator('iframe');
  await expect.poll(()=>ui.locator('#notebook').evaluate(()=>Boolean((globalThis as {ardoisixShell?:unknown}).ardoisixShell))).toBe(true);
  await ui.locator('#notebook').evaluate(async(_,source)=>{
    const g=globalThis as unknown as {ardoisixShell:{host:{createDocument(path:string,source:string):Promise<{kind:string}>}}};
    const ack=await g.ardoisixShell.host.createDocument('Notes/Lune.md',source);
    if(ack.kind!=='created')throw Error('Missing fixture');
  },text);
  await page.goto('./?view=vaults');
  await page.getByText('Actions',{exact:true}).click();
  await page.getByRole('button',{name:'Synchronise',exact:true}).click();
  await page.getByLabel('A paired device',{exact:true}).check();
  await page.getByRole('dialog').last().getByRole('button',{name:'OK'}).click();
  return page;
}

async function backup(page:Page,name:string){
  await page.goto('./?view=vaults');
  const row=page.locator('.browser-vaults li').filter({has:page.getByRole('link',{name,exact:true})});
  await row.getByText('Actions',{exact:true}).click();
  const download=page.waitForEvent('download');
  await row.getByRole('button',{name:'Export backup'}).click();
  const {readFile}=await import('node:fs/promises');
  return JSON.parse(await readFile((await (await download).path())!,'utf8')).files;
}

test('DEVSYNC-014 exchanges only the chosen vault and preserves previous contents after sender disconnects',async({browser})=>{
  test.setTimeout(110_000);
  const relay=await startRelay();
  const marker='One 🌜'.repeat(2200);
  const ok=async(page:Page)=>page.getByRole('dialog').last().getByRole('button',{name:'OK',exact:true}).click();
  try{
    const sender=await device(browser,'Laptop','Phone',relay.url,marker);
    const receiver=await device(browser,'Phone','Laptop',relay.url,'Two');
    await sender.getByRole('radio',{name:'Send this vault'}).check();
    await ok(sender);
    await receiver.getByRole('radio',{name:'Receive into this vault'}).check();
    await ok(receiver);
    await sender.getByRole('radio',{name:/Phone/}).check();
    await ok(sender);
    await receiver.getByRole('radio',{name:/Laptop/}).check();
    await ok(receiver);
    await sender.getByRole('radio',{name:'Create a code'}).check();
    await ok(sender);
    const code=await sender.getByRole('dialog').last().getByRole('textbox').inputValue();
    await ok(sender);
    await receiver.getByRole('radio',{name:'Enter a code'}).check();
    await ok(receiver);
    await receiver.getByRole('dialog').last().getByRole('textbox').fill(code);
    await ok(receiver);
    await sender.getByRole('button',{name:'Send this vault',exact:true}).click({timeout:60_000});
    await receiver.getByRole('button',{name:'Receive into this vault',exact:true}).click();
    await expect(sender.getByText(/The bytes reached the other device/)).toBeVisible({timeout:35_000});
    await sender.close();
    await receiver.getByRole('radio',{name:/Replace the selected vault/}).check();
    await ok(receiver);
    await receiver.getByRole('dialog').last().getByRole('textbox').fill('Orbit original');
    await ok(receiver);
    await expect(receiver.getByText(/The selected vault was saved/)).toBeVisible();
    await ok(receiver);
    expect(await backup(receiver,'Orbit')).toEqual([{path:'Notes/Lune.md',source:marker}]);
    expect(await backup(receiver,'Orbit original')).toEqual([{path:'Notes/Lune.md',source:'Two'}]);
  }finally{await relay.close();}
});
