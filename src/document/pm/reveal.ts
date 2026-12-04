/**
 * ATLAS-033: a block highlighted until the user acts — a decoration, so that
 * it stays while ProseMirror draws the block again, and goes with the next
 * change of the text or of the selection.
 */
import { Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

const key = new PluginKey<DecorationSet>('atlas-reveal');

export function revealPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, set) => {
        const meta = tr.getMeta(key) as { from: number; to: number } | null | undefined;
        if (meta !== undefined) return meta ? DecorationSet.create(tr.doc, [Decoration.node(meta.from, meta.to, { class: 'atlas-revealed' })]) : DecorationSet.empty;
        return tr.docChanged || tr.selectionSet ? DecorationSet.empty : set;
      },
    },
    props: { decorations: (state) => key.getState(state) },
  });
}

/** Mark the block from `from` to `to` (a node's range) in `tr`. */
export const markRevealed = (tr: Transaction, from: number, to: number): Transaction => tr.setMeta(key, { from, to });
