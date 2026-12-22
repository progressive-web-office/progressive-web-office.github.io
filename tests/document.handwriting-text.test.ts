import { afterEach, expect, it, vi } from 'vitest';
import { undo } from 'prosemirror-history';
import { TextSelection } from 'prosemirror-state';
import { DocumentEditor } from '../src/document/editor';
import { emptyDocument, paragraph } from '../src/document/model';
import type { HandwritingInput } from '../src/app/views';
import { t } from '../src/i18n';

let editor: DocumentEditor;
afterEach(() => { editor.destroy(); editor.element.remove(); });

function setup(enabled = true) {
  const doc = emptyDocument();
  doc.blocks = [paragraph('alpha beta')];
  let confirm!: Parameters<HandwritingInput['mountHandwriting']>[1]['onCommit'];
  const dispose = vi.fn();
  const handwritingInput: HandwritingInput = {
    manifestUrl: 'https://example.test/inputs/test/manifest.json',
    mountHandwriting(container, options) {
      expect(options.resources.manifestUrl).toBe(handwritingInput.manifestUrl);
      confirm = options.onCommit;
      const button = document.createElement('button');
      container.append(button);
      button.focus();
      return { dispose };
    },
  };
  editor = new DocumentEditor(doc, { changed: vi.fn(), statusChanged: vi.fn(), choose: vi.fn(),
    handwritingInput: enabled ? handwritingInput : undefined });
  document.body.append(editor.element);
  const view = editor.view;
  const select = (a: number, b = a) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a, b)));
  select(7, 11);
  const command = () => editor.commands().find(c => c.label === t('ink.handwritingInput'));
  return { view, select, command, dispose, commit: () => confirm({ text: 'bonjour', outputType: 'text' }) };
}

it('EMBED-039 replaces the original selection once and isolates Undo from surrounding typing', () => {
  const {view, select, command, commit} = setup();
  view.dispatch(view.state.tr.insertText('!', 11));
  select(7, 11);
  command()!.run();
  expect(commit()).toBe('inserted');
  expect(commit()).toBe('stale');
  expect(view.state.doc.textContent).toBe('alpha bonjour!');
  view.dispatch(view.state.tr.insertText('?'));
  undo(view.state, view.dispatch);
  expect(view.state.doc.textContent).toBe('alpha bonjour!');
  undo(view.state, view.dispatch);
  expect(view.state.doc.textContent).toBe('alpha beta!');
});

it.each(['selection round trip', 'document edit', 'read-only round trip', 'close'] as const)(
  'EMBED-039 refuses a late candidate after %s', reason => {
    const {view, select, command, commit, dispose} = setup();
    command()!.run();
    if (reason === 'selection round trip') { select(1); select(7, 11); }
    if (reason === 'document edit') view.dispatch(view.state.tr.insertText('!', 1));
    if (reason === 'read-only round trip') { editor.setReadOnly(true); editor.setReadOnly(false); }
    if (reason === 'close') {
      const dismiss = editor.element.querySelector<HTMLButtonElement>('dialog > button');
      dismiss!.click();
      expect(dispose).toHaveBeenCalledOnce();
    }
    const before = view.state.doc;
    expect(commit()).toBe('stale');
    expect(view.state.doc).toBe(before);
  });

it('EMBED-039 omits the command when the host supplies no panel', () => {
  expect(setup(false).command()).toBeUndefined();
});
