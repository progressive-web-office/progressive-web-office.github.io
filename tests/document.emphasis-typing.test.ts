// SPDX-FileCopyrightText: 2026 Sébastien Celles
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { history } from 'prosemirror-history';
import { EditorView } from 'prosemirror-view';
import { blocksToPm } from '../src/document/pm/convert';
import { editorInputRules, undoTyping } from '../src/document/pm/plugins';
import { livePlugin, revealedBlock } from '../src/document/pm/live';
import { schema } from '../src/document/pm/schema';
import type { Block } from '../src/document/model';

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((v) => v.destroy()));

function editor(block: Partial<Block> = {}, live = false): EditorView {
  const doc = blocksToPm([{ type: 'paragraph', style: 'normal', runs: [], ...block } as Block]);
  const plugins = [...(live ? [livePlugin({ enabled: () => true })] : []), editorInputRules(), history()];
  const state = EditorState.create({ doc, plugins });
  const view = new EditorView(document.createElement('div'), { state: state.apply(state.tr.setSelection(TextSelection.atEnd(doc))) });
  views.push(view);
  return view;
}

/** Types `text` one character at a time, as the keyboard does. */
function type(view: EditorView, text: string): void {
  for (const char of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (f) => f(view, from, to, char, () => view.state.tr.insertText(char, from, to)));
    if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
  }
}

/** The paragraph as text with its bold and italic parts shown as <b>…</b> and <i>…</i>. */
function shown(view: EditorView): string {
  let out = '';
  view.state.doc.firstChild!.forEach((node) => {
    let text = node.text ?? '';
    if (schema.marks.italic!.isInSet(node.marks)) text = `<i>${text}</i>`;
    if (schema.marks.bold!.isInSet(node.marks)) text = `<b>${text}</b>`;
    out += text;
  });
  return out;
}

describe('DOC-060 bold and italic typed with Markdown delimiters', () => {
  it('makes text between ** or __ bold, and between * or _ italic, as the closing delimiter is typed', () => {
    for (const [typed, result] of [
      ['Un **mot fort**', 'Un <b>mot fort</b>'],
      ['Un __mot fort__', 'Un <b>mot fort</b>'],
      ['Un *mot penché*', 'Un <i>mot penché</i>'],
      ['Un _mot penché_', 'Un <i>mot penché</i>'],
      ['**a**', '<b>a</b>'],
      ['*a*', '<i>a</i>'],
    ]) {
      const view = editor();
      type(view, typed!);
      expect(shown(view), typed).toBe(result);
    }
  });

  it('does not mark the text typed after the closing delimiter', () => {
    const view = editor();
    type(view, '**gras** puis *penché* et la suite');
    expect(shown(view)).toBe('<b>gras</b> puis <i>penché</i> et la suite');
  });

  it('brings back the delimiters as typed on undo right after', () => {
    for (const typed of ['Un **mot**', 'Un _mot_']) {
      const view = editor();
      type(view, typed);
      expect(undoTyping(view.state, view.dispatch)).toBe(true);
      expect(shown(view), typed).toBe(typed);
    }
  });

  it('leaves delimiters after a backslash, inside words with _, around spaces and unmatched', () => {
    for (const typed of ['\\**pas gras**', '\\*pas penché*', 'snake_case_name', 'nom__de__variable', '2 * 3 * 4', '** pas gras **', '*pas penché *', '***', 'a **b']) {
      const view = editor();
      type(view, typed);
      expect(shown(view), typed).toBe(typed);
    }
  });

  it('does not convert in code, nor while a composition is in progress', () => {
    const code = editor({ style: 'code' });
    type(code, '**x**');
    expect(shown(code)).toBe('**x**');

    const marked = editor({ runs: [{ text: 'a**x*b', code: true }] } as Partial<Block>);
    marked.dispatch(marked.state.tr.setSelection(TextSelection.create(marked.state.doc, 1 + 'a**x*'.length)));
    type(marked, '*');
    expect(marked.state.doc.textContent).toBe('a**x**b');

    const composing = editor();
    type(composing, '*mot');
    Object.defineProperty(composing, 'composing', { value: true, configurable: true });
    type(composing, '*');
    expect(shown(composing)).toBe('*mot*');
  });

  it('converts once a composition ends on the closing delimiter, leaving no delimiter behind', async () => {
    for (const [typed, result] of [
      ['*été*', '<i>été</i>'],
      ['**été**', '<b>été</b>'],
      ['_été_', '<i>été</i>'],
      ['Un **mot fort** puis', 'Un <b>mot fort</b> puis'],
    ]) {
      const view = editor();
      // An input method composes the whole text: nothing converts while it composes.
      Object.defineProperty(view, 'composing', { value: true, configurable: true });
      type(view, typed!.endsWith(' puis') ? typed!.slice(0, -' puis'.length) : typed!);
      expect(shown(view), typed).toBe(typed!.endsWith(' puis') ? typed!.slice(0, -' puis'.length) : typed);
      Object.defineProperty(view, 'composing', { value: false, configurable: true });
      view.dom.dispatchEvent(new Event('compositionend'));
      await new Promise((done) => setTimeout(done, 0));
      if (typed!.endsWith(' puis')) type(view, ' puis');
      expect(shown(view), typed).toBe(result);
      // Undo right after the conversion brings back the delimiters.
      if (!typed!.endsWith(' puis')) {
        expect(undoTyping(view.state, view.dispatch)).toBe(true);
        expect(shown(view), typed).toBe(typed);
      }
    }
  });

  it('keeps the Markdown typed in the block shown as Markdown in live preview', () => {
    const view = editor({ runs: [{ text: 'Avant' }] }, true);
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    expect(revealedBlock(view.state)?.text).toBe('Avant');
    type(view, ' **fort**');
    expect(view.state.doc.textContent).toBe('Avant **fort**');
  });
});
