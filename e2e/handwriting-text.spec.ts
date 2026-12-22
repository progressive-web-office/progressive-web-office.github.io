import { expect, test } from '@playwright/test';

test('EMBED-039 confirms a reading in the real editor and restores the selected word with Undo', async ({page}) => {
  // The host provides one fixed candidate through the public mount contract.
  // This exercises the editor and modal; recognition is tested by the provider.
  await page.route('**/handwriting-host.html', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><button id="open">Open input</button><main></main><script type="module" src="./handwriting-host.js"></script>',
  }));
  await page.route('**/handwriting-host.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import { DocumentEditor, readMarkdown, setLocale } from './embed.js';
      setLocale('en');
      const handwritingInput = {
        manifestUrl: new URL('synthetic/manifest.json', location.href).href,
        mountHandwriting(container, {onCommit}) {
          const candidate = document.createElement('button');
          candidate.textContent = 'bonjour';
          candidate.onclick = () => { candidate.dataset.result = onCommit({text: 'bonjour', outputType: 'text'}); };
          container.append(candidate);
          candidate.focus();
          return {dispose() { candidate.remove(); }};
        }
      };
      const editor = new DocumentEditor(readMarkdown('alpha beta', {}), {
        changed() {}, statusChanged() {}, choose() {}, handwritingInput
      });
      document.querySelector('main').append(editor.element);
      const open = document.querySelector('#open');
      open.onmousedown = e => e.preventDefault();
      open.onclick = () => editor.commands().find(c => c.label === 'Handwriting input').run();
    `,
  }));
  await page.goto('./handwriting-host.html');
  const note = page.locator('.ProseMirror[contenteditable=true]').first();
  await expect(note).toContainText('alpha beta');
  await note.click();
  await note.press('End');
  for (let i = 0; i < 4; i++) await note.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('beta');
  await page.getByRole('button', {name:'Open input'}).click();
  const panel = page.getByRole('dialog', {name:'Handwriting input'});
  const candidate = panel.getByRole('button', {name:'bonjour'});
  await candidate.click();
  await expect(candidate).toHaveAttribute('data-result', 'inserted');
  await expect(note).toHaveText('alpha bonjour');
  await candidate.click();
  await expect(candidate).toHaveAttribute('data-result', 'stale');
  await panel.getByRole('button', {name:'Close'}).click();
  await expect(panel).toHaveCount(0);
  await note.press('Control+z');
  await expect(note).toHaveText('alpha beta');
});
