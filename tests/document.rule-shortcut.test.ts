// SPDX-FileCopyrightText: 2026 Sébastien Celles
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';
import { blocksToPm, pmToBlocks } from '../src/document/pm/convert';
import { ruleOnEnter } from '../src/document/pm/commands';
import { EditorView } from 'prosemirror-view';
import { typographyRules } from '../src/document/text-tools';
import type { Block } from '../src/document/model';

const paragraph = (text: string, extra: Record<string, unknown> = {}): Block => ({ type: 'paragraph', style: 'normal', runs: text ? [{ text }] : [], ...extra }) as Block;

/** A state with the cursor at the end of the last paragraph holding `text`. */
function at(blocks: Block[], text: string): EditorState {
  const doc = blocksToPm(blocks);
  let end = -1;
  doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph' && node.textContent === text) end = pos + 1 + node.content.size;
  });
  expect(end).toBeGreaterThan(0);
  const state = EditorState.create({ doc, plugins: [history()] });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, end)));
}

function enter(state: EditorState): EditorState | null {
  let next: Transaction | null = null;
  const done = ruleOnEnter(state, (tr) => (next = tr));
  return done && next ? state.apply(next) : null;
}

describe('DOC-059 a horizontal rule from `---` and Enter', () => {
  it('turns `---`, `***` and `___` alone in a paragraph into a rule and an empty paragraph', () => {
    for (const text of ['---', '***', '___', '-----', '--- ']) {
      const after = enter(at([paragraph('Before'), paragraph(text)], text));
      expect(after, text).not.toBeNull();
      expect(pmToBlocks(after!.doc).map((b) => b.type)).toEqual(['paragraph', 'rule', 'paragraph']);
      const $cursor = after!.selection.$from;
      expect($cursor.parent.type.name).toBe('paragraph');
      expect($cursor.parent.content.size).toBe(0);
      expect($cursor.index(0)).toBe(2);
    }
  });

  it('keeps the rule as `---` in Markdown', () => {
    const after = enter(at([paragraph('---')], '---'))!;
    expect(pmToBlocks(after.doc)[0]).toEqual({ type: 'rule' });
  });

  it('turns `---` into a rule with typography on, which makes an em dash of it while typing', () => {
    const state = at([paragraph('Before'), paragraph('')], '');
    const view = new EditorView(document.createElement('div'), {
      state: EditorState.create({ doc: state.doc, selection: state.selection, plugins: [typographyRules({ enabled: () => true, lang: () => 'fr' }), history()] }),
    });
    for (const char of '---') {
      const { from, to } = view.state.selection;
      const handled = view.someProp('handleTextInput', (f) => f(view, from, to, char, () => view.state.tr.insertText(char, from, to)));
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
    }
    expect(view.state.doc.lastChild!.textContent).toBe('—');
    const after = enter(view.state);
    expect(after).not.toBeNull();
    expect(pmToBlocks(after!.doc).map((b) => b.type)).toEqual(['paragraph', 'rule', 'paragraph']);
    view.destroy();
  });

  it('keeps an em dash that opens a line of dialogue, and a lone en dash', () => {
    expect(enter(at([paragraph('— Bonjour')], '— Bonjour'))).toBeNull();
    expect(enter(at([paragraph('–')], '–'))).toBeNull();
  });

  it('leaves other text, headings, lists, code and mixed characters alone', () => {
    const cases: [Block, string][] = [
      [paragraph('--'), '--'],
      [paragraph('-*-'), '-*-'],
      [paragraph('a ---'), 'a ---'],
      [paragraph('---', { style: 'h1' }), '---'],
      [paragraph('---', { style: 'quote' }), '---'],
      [paragraph('---', { style: 'code' }), '---'],
      [paragraph('---', { list: { ordered: false, level: 0 } }), '---'],
    ];
    for (const [block, text] of cases) expect(enter(at([block], text)), JSON.stringify(block)).toBeNull();
  });

  it('acts only with the cursor at the end and nothing selected', () => {
    const state = at([paragraph('---')], '---');
    const start = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
    expect(enter(start)).toBeNull();
    const range = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
    expect(enter(range)).toBeNull();
  });

  it('leaves the text where a rule is not allowed, in a table cell', () => {
    const table = { type: 'table', rows: [[{ blocks: [paragraph('---')] }]] } as Block;
    expect(enter(at([table], '---'))).toBeNull();
  });

  it('brings the typed text back with Undo', () => {
    const after = enter(at([paragraph('---')], '---'))!;
    let restored: EditorState | null = null;
    undo(after, (tr) => (restored = after.apply(tr)));
    expect(restored!.doc.childCount).toBe(1);
    expect(restored!.doc.firstChild!.type.name).toBe('paragraph');
    expect(restored!.doc.textContent).toBe('---');
  });
});
