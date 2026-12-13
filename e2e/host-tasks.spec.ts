import { expect, test } from '@playwright/test';

test.use({viewport:{width:375,height:720},hasTouch:true});

test('EMBED-029: a phone-sized host tab saves a task and opens its line', async ({page}) => {
  await page.route('**/task-host.html', route => route.fulfill({contentType:'text/html',body:
    '<meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="./task-host.js"></script>'}));
  await page.route('**/task-host.js', route => route.fulfill({contentType:'text/javascript',body:`
    import {TasksView} from './embed.js';
    let text = '- [ ] Order parts #lab\\r\\n- [x] Measure';
    let revision = 'r1';
    const root = document.querySelector('main');
    const manifest = await (await fetch('./embed-manifest.json')).json();
    for (const href of manifest.styles) { const s = document.createElement('link'); s.rel='stylesheet'; s.href=href; document.head.append(s); }
    new TasksView(root, {
      notes:async()=>['Work/Plan.md'], read:async()=>({text,revision}),
      write:async(path, next, rev)=>{ if(rev!==revision) return {ok:false,code:'conflict'}; text=next; revision='r2'; root.dataset.saved=next; return {ok:true,revision}; },
      open:(path,line)=>{ root.dataset.opened=path+'#'+line; }
    });`}));
  await page.goto('./task-host.html');
  await page.getByRole('searchbox').fill('parts #lab');
  await page.getByRole('checkbox',{name:'Order parts #lab'}).tap();
  await expect(page.locator('main')).toHaveAttribute('data-saved','- [x] Order parts #lab\r\n- [x] Measure');
  await page.getByRole('button',{name:'Order parts #lab'}).tap();
  await expect(page.locator('main')).toHaveAttribute('data-opened','Work/Plan.md#1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
