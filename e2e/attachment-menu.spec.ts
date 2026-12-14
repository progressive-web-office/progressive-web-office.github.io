import { expect, test, type Page } from '@playwright/test';

async function openHost(page: Page, source: string) {
  await page.route('**/attachment-host.html', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><output id="notice"></output><script type="module">
    import {DocumentEditor, readMarkdown} from './embed.js';
    const manifest = await (await fetch('./embed-manifest.json')).json();
    for(const href of manifest.styles) document.head.append(Object.assign(document.createElement('link'), {rel:'stylesheet', href}));
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const doc = readMarkdown(${JSON.stringify(source)}, {keepImageLinks:true, resolveImage:()=>({data:svg, mediaType:'image/svg+xml'})});
    window.files = [];
    const ed = new DocumentEditor(doc, {changed(){}, statusChanged(){}, choose(){},
      notify(message){document.querySelector('#notice').textContent=message},
      embedFile:async target=>({path:target,bytes:new Uint8Array()}),
      linkedFiles:()=>({delete:src=>{window.files.push(src);return new Promise((ok,fail)=>{window.answer=ok;window.refuse=fail})}})
    });
    document.body.append(ed.element);
    window.ed=ed;
    </script>`,
  }));
  await page.goto('./attachment-host.html');
  await expect(page.locator('.ProseMirror')).toBeVisible();
}

test('EMBED-030 adjacent audio inclusions, alias, undo and keyboard video menu', async ({page}) => {
  await openHost(page,'Before ![[clip.wav|first]]![[clip.wav|second]] after ![[film.mp4]].');
  const audio = page.locator('.ProseMirror .note-embed-audio');
  await expect(audio).toHaveCount(2);
  await audio.nth(1).locator('audio').click({button:'right'});
  await page.getByRole('menuitem',{name:'Remove from the note'}).click();
  await expect(audio).toHaveCount(1);
  const links=page.locator('.ProseMirror a[href="wiki:!clip.wav"]');
  await expect(links).toHaveText(['first']);
  const saved = () => page.evaluate(async () => new TextDecoder().decode(await (window as any).ed.save('md')));
  expect(await saved()).toContain('Before ![[clip.wav|first]] after ![[film.mp4]].');
  expect(await page.evaluate(()=>(window as any).files)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect(links).toHaveText(['first','second']);
  expect(await saved()).toContain('![[clip.wav|first]]![[clip.wav|second]]');
  const actions=page.locator('.note-embed-video').getByRole('button',{name:/attachment actions/i});
  await actions.focus();
  await actions.press('Enter');
  await page.getByRole('menuitem',{name:'Delete the file…'}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).files)).toEqual(['film.mp4']);
  await page.evaluate(()=>(window as any).answer('cancelled'));
  await expect(page.locator('.note-embed-video')).toHaveCount(1);
  await actions.click();
  await page.getByRole('menuitem',{name:'Delete the file…'}).click();
  await page.evaluate(()=>(window as any).answer('deleted'));
  await expect(page.locator('.note-embed-video')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.note-embed-video')).toHaveCount(1);
  expect(await page.evaluate(()=>(window as any).files)).toHaveLength(2);
});

for (const kind of ['image','audio']) {
  test(`EMBED-030 a pending ${kind} deletion never removes another occurrence or overwrites edits`, async ({page}) => {
    const item=kind==='image'?'![[shot.svg]]':'![[tone.wav]]';
    await openHost(page, `First ${item} and second ${item}.`);
    const objects=page.locator(kind==='image'?'.ProseMirror img[data-resource]':'.ProseMirror audio');
    await expect(objects).toHaveCount(2);
    await objects.nth(1).click({button:'right'});
    await page.getByRole('menuitem',{name:'Delete the file…'}).click();
    await page.evaluate(()=>{
      const view=(window as any).ed.view;
      view.dispatch(view.state.tr.insertText('New draft. ',1));
      (window as any).answer('deleted');
    });
    await expect(page.locator('#notice')).toContainText('reference');
    await expect(objects).toHaveCount(2);
    await expect(page.locator('.ProseMirror')).toContainText('New draft.');
  });
}

test('EMBED-030 one-use image handle, separate undo steps and discarded handles', async ({page}) => {
  await openHost(page, 'Before ![[shot.svg]] between ![[shot.svg]] after.');
  const images = page.locator('.ProseMirror img[data-resource]');
  await expect(images).toHaveCount(2);
  await page.evaluate(() => {
    const ed = (window as any).ed;
    const view = ed.view;
    view.dispatch(view.state.tr.insertText('Kept. ', 1));
  });
  const result = await images.nth(1).evaluate(img => {
    const handle = (window as any).ed.attachmentAt(img);
    return [handle.ref, handle.removeReference(), handle.removeReference()];
  });
  expect(result).toEqual(['shot.svg', 'removed', 'stale']);
  const save = () => page.evaluate(async () => new TextDecoder().decode(await (window as any).ed.save('md')));
  expect(await save()).toContain('Kept. Before ![[shot.svg]] between  after.');
  await page.locator('.ProseMirror').focus();
  await page.keyboard.press('Control+z');
  await expect(images).toHaveCount(2);
  expect(await save()).toContain('Kept. Before ![[shot.svg]] between ![[shot.svg]] after.');
  await page.keyboard.press('Control+z');
  expect(await save()).not.toContain('Kept.');
  const blocked = await images.first().evaluate(img => {
    const ed = (window as any).ed;
    const first = ed.attachmentAt(img);
    ed.setReadOnly(true);
    const locked = ed.attachmentAt(img).removeReference();
    ed.setReadOnly(false);
    const old = first.removeReference();
    const last = ed.attachmentAt(img);
    ed.destroy();
    return [locked, old, last.removeReference()];
  });
  expect(blocked).toEqual(['readOnly', 'stale', 'stale']);
});

test('EMBED-030 touch actions open without hover and rejection leaves the inclusion', async ({browser, baseURL}) => {
  const ctx = await browser.newContext({baseURL, hasTouch:true, isMobile:true, viewport:{width:393,height:852}});
  try {
    const page = await ctx.newPage();
    await openHost(page, 'Keep ![[film.mp4]].');
    const video = page.locator('.note-embed-video');
    const actions = video.getByRole('button', {name:'Attachment actions'});
    const box = await actions.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await actions.tap();
    await page.getByRole('menuitem', {name:'Delete the file…'}).tap();
    await page.evaluate(() => (window as any).refuse(new Error('Deletion refused')));
    await expect(page.locator('#notice')).toHaveText('Deletion refused');
    await expect(video).toHaveCount(1);
  } finally { await ctx.close(); }
});

test('DRAW-039 an empty fenced payload can be identified without changing the note', async ({page}) => {
  const block = '\u0060\u0060\u0060inkml\n<ink xmlns="http://www.w3.org/2003/InkML"/>\n\u0060\u0060\u0060';
  await openHost(page, block);
  const values = await page.evaluate(async () => {
    const moduleURL = new URL('./embed.js', location.href).href;
    const {drawingContent} = await import(moduleURL);
    const save = async () => new TextDecoder().decode(await (window as any).ed.save('md'));
    const before = await save();
    const xml = before.split('\n').find(line => line.startsWith('<ink'))!;
    return [drawingContent(xml), drawingContent('<bad'), drawingContent('<other/>'), before === await save()];
  });
  expect(values).toEqual(['empty','invalid','unsupported',true]);
});
