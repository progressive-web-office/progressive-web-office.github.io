/** Editing commands of the text editor (DOC-003..DOC-008). */
import { Fragment, type Mark, type MarkType, type Node as PmNode } from 'prosemirror-model';
import { NodeSelection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { splitBlockAs } from 'prosemirror-commands';
import type { Align, ParagraphStyle } from '../model';
import { schema } from './schema';

const MAX_LEVEL = 8;

/** Paragraphs touched by the selection (with their positions). */
export function selectedParagraphs(state: EditorState): { node: PmNode; pos: number }[] {
  const out: { node: PmNode; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === schema.nodes.paragraph) {
      out.push({ node, pos });
      return false;
    }
    return true;
  });
  if (!out.length) {
    const $from = state.selection.$from;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (node.type === schema.nodes.paragraph) out.push({ node, pos: $from.before(d) });
    }
  }
  return out;
}

function updateParagraphs(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, change: (attrs: Record<string, unknown>) => Record<string, unknown> | null): boolean {
  const paragraphs = selectedParagraphs(state);
  if (!paragraphs.length) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  for (const { node, pos } of paragraphs) {
    const next = change({ ...node.attrs });
    if (next) tr.setNodeMarkup(pos, undefined, next);
  }
  dispatch(tr.scrollIntoView());
  return true;
}

/** The style of the paragraph at the cursor. */
export function currentStyle(state: EditorState): ParagraphStyle {
  return (selectedParagraphs(state)[0]?.node.attrs.style as ParagraphStyle | undefined) ?? 'normal';
}

export const setStyle =
  (style: ParagraphStyle): Command =>
  (state, dispatch) =>
    updateParagraphs(state, dispatch, (a) => ({ ...a, style, named: null, ...(style !== 'normal' ? { listOrdered: null, listLevel: 0 } : {}) }));

/** DOC-053: a named style of the document given to the paragraphs (a normal paragraph with that look). */
export const setNamedStyle =
  (id: string): Command =>
  (state, dispatch) =>
    updateParagraphs(state, dispatch, (a) => ({ ...a, style: 'normal', named: id }));

export function currentNamed(state: EditorState): string | null {
  return (selectedParagraphs(state)[0]?.node.attrs.named as string | null | undefined) ?? null;
}

export const setAlign =
  (align: Align): Command =>
  (state, dispatch) =>
    updateParagraphs(state, dispatch, (a) => ({ ...a, align: align === 'left' ? null : align }));

export function currentAlign(state: EditorState): Align {
  return (selectedParagraphs(state)[0]?.node.attrs.align as Align | null) ?? 'left';
}

/** Whether every selected paragraph is a list item of this kind. */
export function inList(state: EditorState, ordered?: boolean): boolean {
  const ps = selectedParagraphs(state);
  return ps.length > 0 && ps.every(({ node }) => node.attrs.listOrdered !== null && (ordered === undefined || node.attrs.listOrdered === ordered));
}

/** Turn the selected paragraphs into (or out of) a bulleted or numbered list. */
export const toggleList =
  (ordered: boolean): Command =>
  (state, dispatch) => {
    const remove = inList(state, ordered);
    return updateParagraphs(state, dispatch, (a) => (remove ? { ...a, listOrdered: null, listLevel: 0 } : { ...a, style: 'normal', listOrdered: ordered, listLevel: a.listOrdered === null ? 0 : a.listLevel }));
  };

/** Indent (+1) or outdent (-1) list items; false outside lists. */
export const shiftListLevel =
  (delta: 1 | -1): Command =>
  (state, dispatch) => {
    if (!inList(state)) return false;
    return updateParagraphs(state, dispatch, (a) => ({ ...a, listLevel: Math.max(0, Math.min(MAX_LEVEL, (a.listLevel as number) + delta)) }));
  };

/**
 * Enter: an empty list item leaves the list; headings are followed by normal
 * text; lists, quotes and alignment carry on. In code paragraphs Enter adds a
 * line, and Enter on an empty last line leaves the code.
 */
export const enter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const para = $from.parent;
  if (para.type !== schema.nodes.paragraph) return false;
  const a = para.attrs;
  if (empty && a.listOrdered !== null && para.content.size === 0) {
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...a, listOrdered: null, listLevel: 0 }));
    return true;
  }
  if (a.style === 'code' && empty) {
    const atEnd = $from.parentOffset === para.content.size;
    const last = para.lastChild;
    if (atEnd && last?.type === schema.nodes.hard_break) {
      if (dispatch) {
        const tr = state.tr.delete($from.pos - 1, $from.pos);
        tr.split($from.pos - 1, 1, [{ type: schema.nodes.paragraph!, attrs: { style: 'normal', align: null, listOrdered: null, listLevel: 0 } }]);
        dispatch(tr.scrollIntoView());
      }
      return true;
    }
    if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.nodes.hard_break!.create()).scrollIntoView());
    return true;
  }
  return splitBlockAs((node, atEnd) => {
    const heading = /^h\d$/.test(node.attrs.style as string);
    return { type: schema.nodes.paragraph!, attrs: { ...node.attrs, style: heading && atEnd ? 'normal' : node.attrs.style } };
  })(state, dispatch);
};

/**
 * `---`, `***` or `___` alone in a paragraph: a thematic break, as in Markdown. An em dash
 * alone is `---` as typography (DOC-031) leaves it while typing.
 */
const RULE_TEXT = /^(?:-{3,}|\*{3,}|_{3,}|—)\s*$/;

/**
 * Enter at the end of a paragraph of normal text holding only `---` (or the em dash
 * typography made of it), `***` or `___`:
 * a horizontal rule and an empty paragraph for the cursor (DOC-059). Lists, other
 * styles and places where a rule is not allowed (a table cell) keep the text.
 */
export const ruleOnEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const para = $from.parent;
  if (!empty || para.type !== schema.nodes.paragraph || $from.parentOffset !== para.content.size) return false;
  const a = para.attrs;
  if (a.style !== 'normal' || a.listOrdered !== null) return false;
  let onlyText = true;
  para.forEach((child) => {
    if (!child.isText) onlyText = false;
  });
  if (!onlyText || !RULE_TEXT.test(para.textContent)) return false;
  const rule = schema.nodes.horizontal_rule!;
  const index = $from.index(-1);
  if (!$from.node(-1).canReplaceWith(index, index + 1, rule)) return false;
  if (dispatch) {
    const pos = $from.before();
    const tr = state.tr.replaceWith(pos, pos + para.nodeSize, [rule.create(), schema.nodes.paragraph!.create()]);
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Backspace at the start of a list item or styled paragraph removes the list or style first. */
export const backspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.parent.type !== schema.nodes.paragraph) return false;
  const a = $from.parent.attrs;
  if (a.listOrdered !== null) {
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, a.listLevel > 0 ? { ...a, listLevel: a.listLevel - 1 } : { ...a, listOrdered: null, listLevel: 0 }));
    return true;
  }
  if (a.style === 'quote' || a.style === 'code') {
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...a, style: 'normal' }));
    return true;
  }
  return false;
};

export function markActive(state: EditorState, type: MarkType): boolean {
  const { from, $from, to, empty } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
  return state.doc.rangeHasMark(from, to, type);
}

/** The link around the cursor, if any. */
export function linkAt(state: EditorState): Mark | undefined {
  return schema.marks.link!.isInSet(state.selection.$from.marks()) ?? undefined;
}

/** The extent of the link at the cursor (or around the selection), if any. */
export function linkRange(state: EditorState): { from: number; to: number } | undefined {
  const type = schema.marks.link!;
  const $from = state.selection.$from;
  const mark = type.isInSet($from.marks()) ?? (state.selection.empty ? undefined : type.isInSet($from.nodeAfter?.marks ?? []));
  if (!mark) return undefined;
  // The children of the paragraph carrying this very link, around the cursor.
  const kids: { from: number; to: number; linked: boolean }[] = [];
  $from.parent.forEach((child, offset) => {
    const from = $from.start() + offset;
    kids.push({ from, to: from + child.nodeSize, linked: !!mark.isInSet(child.marks) });
  });
  let i = kids.findIndex((k) => k.linked && k.from <= $from.pos && $from.pos <= k.to);
  if (i < 0) return undefined;
  let j = i;
  while (i > 0 && kids[i - 1]!.linked) i--;
  while (j < kids.length - 1 && kids[j + 1]!.linked) j++;
  return { from: kids[i]!.from, to: kids[j]!.to };
}

/** Remove the link at the cursor, keeping its text. */
export const removeLink: Command = (state, dispatch) => {
  const range = linkRange(state);
  if (!range) return false;
  dispatch?.(state.tr.removeMark(range.from, range.to, schema.marks.link!));
  return true;
};

/** Link the selection, or insert the URL as a linked text at the cursor. */
export const setLink =
  (href: string): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const mark = schema.marks.link!.create({ href });
    const { from, to, empty } = state.selection;
    if (empty) dispatch(state.tr.insert(from, schema.text(href, [mark])).scrollIntoView());
    else dispatch(state.tr.removeMark(from, to, schema.marks.link).addMark(from, to, mark).scrollIntoView());
    return true;
  };

/** Insert an inline atom (image, equation…) at the cursor, replacing the selection. */
export const insertInline =
  (node: PmNode): Command =>
  (state, dispatch) => {
    if (dispatch) dispatch(state.tr.replaceSelectionWith(node).scrollIntoView());
    return true;
  };

/**
 * Insert a block-like atom (diagram, code cell) in its own paragraph: it replaces
 * an empty paragraph, otherwise goes after the current one, and an empty
 * paragraph follows when it would be the last block.
 */
export const insertOnOwnLine =
  (node: PmNode): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const $from = state.selection.$from;
    const holder = schema.nodes.paragraph!.create(null, node);
    const tr = state.tr;
    const depth = Math.max(1, $from.depth);
    const parent = $from.node(depth);
    let pos: number;
    if (parent.type === schema.nodes.paragraph && parent.content.size === 0) {
      pos = $from.before(depth);
      tr.replaceWith(pos, pos + parent.nodeSize, holder);
    } else {
      pos = $from.after(depth);
      tr.insert(pos, holder);
    }
    const after = pos + holder.nodeSize;
    if (after >= tr.doc.content.size || tr.doc.resolve(after).parent !== tr.doc.resolve(pos).parent || tr.doc.nodeAt(after) === null) {
      if (tr.doc.nodeAt(after) === null) tr.insert(after, schema.nodes.paragraph!.create());
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after + 1, tr.doc.content.size))));
    dispatch(tr.scrollIntoView());
    return true;
  };

/** A rows × cols table with empty cells, followed by an empty paragraph. */
export const insertTable =
  (rows = 3, cols = 3): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const cell = () => schema.nodes.table_cell!.create(null, schema.nodes.paragraph!.create());
    const table = schema.nodes.table!.create(null, Array.from({ length: rows }, () => schema.nodes.table_row!.create(null, Array.from({ length: cols }, cell))));
    const $from = state.selection.$from;
    const pos = $from.depth > 0 ? $from.after(1) : state.doc.content.size;
    const tr = state.tr.insert(pos, Fragment.from([table, schema.nodes.paragraph!.create()]));
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 3)));
    dispatch(tr.scrollIntoView());
    return true;
  };

export const insertRule = (page = false, column = false): Command => (state, dispatch) => {
  if (!dispatch) return true;
  const $from = state.selection.$from;
  // After the block holding the cursor, in its columns if any (DOC-049).
  let d = $from.depth;
  while (d > 1 && $from.node(d - 1).type !== schema.nodes.columns) d--;
  const pos = $from.depth > 0 ? $from.after(d) : state.doc.content.size;
  const tr = state.tr.insert(pos, Fragment.from([schema.nodes.horizontal_rule!.create({ page, column: column && !page }), schema.nodes.paragraph!.create()]));
  tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2)));
  dispatch(tr.scrollIntoView());
  return true;
};

/** The atom node selected or at a position. */
export function selectedNode(state: EditorState): PmNode | undefined {
  return state.selection instanceof NodeSelection ? state.selection.node : undefined;
}

// --- character and paragraph formatting (DOC-020) -----------------------------

/** Set a valued mark (font, size, colour, highlight) on the selection, or remove it with `null`. */
export const setMarkValue =
  (type: MarkType, attrs: Record<string, unknown> | null): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const { from, to, empty } = state.selection;
    if (empty) {
      const marks = type.removeFromSet(state.storedMarks ?? state.selection.$from.marks());
      dispatch(state.tr.setStoredMarks(attrs ? type.create(attrs).addToSet(marks) : marks));
      return true;
    }
    const tr = state.tr.removeMark(from, to, type);
    if (attrs) tr.addMark(from, to, type.create(attrs));
    dispatch(tr);
    return true;
  };

/** The value of a mark attribute at the cursor (or the start of the selection). */
export function markValue(state: EditorState, type: MarkType, attr: string): unknown {
  const { $from, empty } = state.selection;
  const marks = empty ? (state.storedMarks ?? $from.marks()) : (state.doc.nodeAt($from.pos)?.marks ?? $from.marks());
  return type.isInSet(marks)?.attrs[attr];
}

/** Change paragraph attributes of the selected paragraphs (null resets). */
export const setParagraphAttrs =
  (attrs: Record<string, unknown>): Command =>
  (state, dispatch) =>
    updateParagraphs(state, dispatch, (a) => ({ ...a, ...attrs }));

export function paragraphAttr(state: EditorState, name: string): unknown {
  return selectedParagraphs(state)[0]?.node.attrs[name];
}

const INDENT_STEP = 36; // pt (1.27 cm), Word's and LibreOffice's default tab

/** Indent: list items change level, other paragraphs move by one step. */
export const changeIndent =
  (delta: 1 | -1): Command =>
  (state, dispatch) => {
    if (inList(state)) return shiftListLevel(delta)(state, dispatch);
    return updateParagraphs(state, dispatch, (a) => {
      const next = Math.max(0, ((a.indent as number | null) ?? 0) + delta * INDENT_STEP);
      return { ...a, indent: next || null };
    });
  };

const DIRECT_MARKS = ['bold', 'italic', 'underline', 'strike', 'smallCaps', 'size', 'color', 'font', 'highlight'];

/** Remove character formatting (links and inline code stay) and paragraph spacing. */
export const clearFormatting: Command = (state, dispatch) => {
  if (!dispatch) return true;
  const { from, to } = state.selection;
  const tr = state.tr;
  for (const name of DIRECT_MARKS) tr.removeMark(from, to, schema.marks[name]!);
  for (const { node, pos } of selectedParagraphs(state)) {
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: null, indent: null, firstLine: null, spaceBefore: null, spaceAfter: null, lineHeight: null });
  }
  tr.setStoredMarks([]);
  dispatch(tr.scrollIntoView());
  return true;
};

/** Insert a table of contents before the current block (DOC-023). */
export const insertToc: Command = (state, dispatch) => {
  if (!dispatch) return true;
  const $from = state.selection.$from;
  const pos = $from.depth > 0 ? $from.before(1) : 0;
  dispatch(state.tr.insert(pos, schema.nodes.toc!.create()).scrollIntoView());
  return true;
};

// --- cross-references (DOC-026) -------------------------------------------------

/** The paragraph holding the cursor, with its position. */
function currentParagraph(state: EditorState): { node: PmNode; pos: number } | undefined {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type === schema.nodes.paragraph) return { node, pos: $from.before(d) };
  }
  return undefined;
}

/** Whether the cursor is in a paragraph holding a display equation. */
export function inDisplayEquation(state: EditorState): boolean {
  const p = currentParagraph(state);
  let found = false;
  p?.node.forEach((c) => {
    if (c.type === schema.nodes.math && c.attrs.display) found = true;
  });
  return found;
}

/**
 * A caption "Figure 3: text" (or "Table 1: text"): after the current block,
 * or above the table holding the cursor.
 */
export const insertCaption =
  (kind: 'figure' | 'table', word: string, text: string, anchor: string): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const $from = state.selection.$from;
    const inTable = $from.depth > 1 && $from.node(1).type.spec.tableRole === 'table';
    const pos = $from.depth === 0 ? state.doc.content.size : kind === 'table' && inTable ? $from.before(1) : $from.after(1);
    const content = [schema.text(`${word} `), schema.nodes.seq!.create({ kind }), ...(text ? [schema.text(`: ${text}`)] : [])];
    const caption = schema.nodes.paragraph!.create({ style: 'caption', align: 'center', anchor }, content);
    const tr = state.tr.insert(pos, caption);
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + caption.nodeSize - 1)));
    dispatch(tr.scrollIntoView());
    return true;
  };

/** Number the display equation holding the cursor: `(n)` at its end. */
export const numberEquation =
  (anchor: string): Command =>
  (state, dispatch) => {
    const p = currentParagraph(state);
    if (!p || !inDisplayEquation(state)) return false;
    let numbered = false;
    p.node.forEach((c) => {
      if (c.type === schema.nodes.seq) numbered = true;
    });
    if (numbered) return false;
    if (!dispatch) return true;
    const tr = state.tr.insert(p.pos + p.node.nodeSize - 1, schema.nodes.seq!.create({ kind: 'equation' }));
    if (!p.node.attrs.anchor) tr.setNodeMarkup(p.pos, undefined, { ...p.node.attrs, anchor });
    dispatch(tr);
    return true;
  };

/** Insert a reference to the paragraph with this anchor; `anchorAt` first anchors a heading. */
export const insertCrossReference =
  (id: string, anchorAt?: number): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const tr = state.tr;
    if (anchorAt !== undefined) {
      const node = tr.doc.nodeAt(anchorAt);
      if (node) tr.setNodeMarkup(anchorAt, undefined, { ...node.attrs, anchor: id });
    }
    tr.replaceSelectionWith(schema.nodes.xref!.create({ ref: id }), false);
    dispatch(tr.scrollIntoView());
    return true;
  };

/** Insert a block (e.g. the list of references) after the current top-level block. */
export const insertBlockAfter =
  (node: PmNode): Command =>
  (state, dispatch) => {
    if (!dispatch) return true;
    const $from = state.selection.$from;
    const pos = $from.depth > 0 ? $from.after(1) : state.doc.content.size;
    dispatch(state.tr.insert(pos, node).scrollIntoView());
    return true;
  };
