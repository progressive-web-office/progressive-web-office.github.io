import { expect, test, type Page } from '@playwright/test';

async function host(page: Page) {
  await page.route('**/result-host.html', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><output id="result"></output>
      <script type="module">
        import { editDrawing, editDrawingResult } from './embed.js';
        const manifest = await (await fetch('./embed-manifest.json')).json();
        for (const href of manifest.styles) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
        globalThis.startEdit = (source, legacy) => {
          result.textContent = '';
          const edit = legacy ? editDrawing : editDrawingResult;
          edit(document.body, source, {sketch:false}).then(value => result.textContent = JSON.stringify(value));
        };
      </script>`,
  }));
  await page.goto('./result-host.html');
  await page.waitForFunction(() => 'startEdit' in window);
}

function edit(page: Page, source: string, legacy = false) {
  return page.evaluate(([text, old]) => {
    (window as unknown as { startEdit(text: string, legacy: boolean): void }).startEdit(text, old);
  }, [source, legacy] as const);
}

test('DRAW-038 deleting traces keeps metadata, and only Done can report emptied', async ({ page }) => {
  await host(page);
  const source = '<ink xmlns="http://www.w3.org/2003/InkML"><annotation>keep</annotation><!--also keep--><trace xml:id="first">1 1</trace><trace xml:id="second">2 2</trace></ink>';
  for (const action of ['cancel', 'partial', 'empty']) {
    await edit(page, source);
    const dialog = page.getByRole('dialog');
    const remove = dialog.getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    if (action !== 'partial') await remove.click();
    await dialog.getByRole('button', { name: action === 'cancel' ? 'Cancel' : 'Done', exact: true }).click();
    const result = page.locator('#result');
    if (action === 'partial') {
      await expect(result).toContainText('"status":"saved"');
      const xml = JSON.parse(await result.innerText()).text;
      expect(xml).toContain('<annotation>keep</annotation><!--also keep-->');
      expect(xml).toContain('xml:id="second"');
      expect(xml).not.toContain('xml:id="first"');
    } else await expect(result).toHaveText(JSON.stringify({ status: action === 'empty' ? 'emptied' : 'cancelled' }));
  }
});

test('DRAW-038 emptying a composite through the editor, including undo before Done', async ({ page }) => {
  await host(page);
  // Start with a stroke and add a rectangle in the real 1.17-compatible editor.
  await edit(page, '<ink xmlns="http://www.w3.org/2003/InkML"><trace>10 10,20 20</trace></ink>', true);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Rectangle', exact: true }).click();
  const stage = dialog.locator('.draw-stage');
  const box = (await stage.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 25, y + 20, { steps: 3 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  const result = page.locator('#result');
  await expect(result).toContainText('pwo-ink');
  const source = JSON.parse(await result.innerText()) as string;
  expect(source).toContain('<rect data-id=');
  for (const undo of [true, false]) {
    await edit(page, source);
    const objects = dialog.locator('.draw-objects button');
    await expect(objects).toHaveCount(2);
    for (let remaining = 1; remaining >= 0; remaining--) {
      await objects.last().click();
      await stage.press('Delete');
      await expect(objects).toHaveCount(remaining);
    }
    if (undo) {
      await stage.press('Control+z');
      await expect(objects).toHaveCount(1);
    }
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    if (undo) await expect(result).toContainText('"status":"saved"');
    else await expect(result).toHaveText('{"status":"emptied"}');
  }
});
