/**
 * The graph of the links between the notes of a folder (FOLDER-034,
 * FOLDER-035), as the data of the relations view of semantic-atlas (MIT):
 * drawn in the atlas window (src/folder/atlas/window.ts), its layout computed
 * by its engine (WebAssembly) on the device. Links to notes not written yet
 * lead to notes of their own, drawn hollow; opening one offers to create it
 * (FOLDER-005). EMBED-019: on request, the files the notes insert or link
 * to are nodes too, of kind `attachment`. EMBED-021: on request, the notes
 * closest in meaning are linked too, in a list of their own (`meaning`).
 */
import type { EdgeInput, RelationsData } from '@semanticatlas/pwo';
import { basename, findPath } from '../fs/path';
import { noteName } from './vault';

/** A node of the graph: a note, or (EMBED-019) a file inserted in the notes or linked from them. */
export type GraphNode = RelationsData['nodes'][number] & { kind?: 'attachment' };
/**
 * The graph of the notes. EMBED-021: `meaning`, the links by meaning, pairs of
 * indexes of `nodes` (the smaller first), once per pair of notes; never in
 * `edges`, whose written links stay as they are.
 */
export type NotesGraph = Omit<RelationsData, 'nodes'> & { nodes: GraphNode[]; meaning?: [number, number][] };

/** EMBED-019: whether a node of the graph is a file rather than a note. */
export const isFileNode = (node: unknown): boolean => (node as GraphNode | undefined)?.kind === 'attachment';

/**
 * The notes as nodes named by their file name; links between them, and links
 * to notes that do not exist yet, from them. EMBED-019: with `files` (each
 * note linked to a file it uses), the files used by the notes shown, named
 * with their extension; a link of a note naming one of its files is drawn to
 * it, not to a note not written yet.
 */
export function notesGraphData(notes: string[], links: { from: string; to: string }[], unresolved: Map<string, { from: string }[]>, files?: readonly { from: string; to: string }[]): NotesGraph {
  const shown = new Set(notes);
  const used = new Map<string, Set<string>>();
  for (const f of files ?? []) if (shown.has(f.from) && !shown.has(f.to)) used.set(f.from, (used.get(f.from) ?? new Set()).add(f.to));
  const edges: EdgeInput[] = links.filter((l) => shown.has(l.from) && shown.has(l.to)).map((l) => ({ from: l.from, to: l.to, kind: 'link', count: 1 }));
  for (const [target, froms] of unresolved) {
    const counts = new Map<string, number>();
    for (const { from } of froms) {
      if (!shown.has(from)) continue;
      const mine = used.get(from);
      if (mine && findPath(target, from, [...mine])) continue;
      counts.set(from, (counts.get(from) ?? 0) + 1);
    }
    for (const [from, count] of counts) edges.push({ from, to: target, kind: 'unresolved', count });
  }
  const nodes: GraphNode[] = notes.map((id) => ({ id, label: noteName(id) }));
  const fileNodes = new Set<string>();
  const drawn = new Set<string>();
  for (const { from, to } of files ?? []) {
    const key = JSON.stringify([from, to]);
    if (!used.get(from)?.has(to) || drawn.has(key)) continue;
    drawn.add(key);
    if (!fileNodes.has(to)) nodes.push({ id: to, label: basename(to), kind: 'attachment' });
    fileNodes.add(to);
    edges.push({ from, to, kind: 'embed', count: 1 });
  }
  return { nodes, edges };
}

/** EMBED-021: the number of notes closest in meaning linked to each note, from 1 to 10 (3 when not a number). */
export function meaningCount(n: unknown): number {
  const x = typeof n === 'number' ? n : typeof n === 'string' && n.trim() ? Number(n) : Number.NaN;
  return Number.isFinite(x) ? Math.max(1, Math.min(10, Math.round(x))) : 3;
}

const isNote = (node: GraphNode | undefined): boolean => !!node && !isFileNode(node) && ((node as { kind?: string }).kind ?? 'note') === 'note';

/**
 * EMBED-021: the graph with its links by meaning: each note linked to the `k`
 * notes of the graph closest to it (`closest` gives them, the closest first),
 * once per pair; a written link between the same two notes takes precedence,
 * so the pair is left out. Notes only: neither the files nor the notes not
 * written yet. The written links are left as they are.
 */
export function withMeaning(graph: NotesGraph, closest: (id: string) => readonly string[], k: number): NotesGraph {
  const count = meaningCount(k);
  const index = new Map<string, number>();
  graph.nodes.forEach((n, i) => {
    if (isNote(n)) index.set(n.id, i);
  });
  const key = (a: number, b: number): string => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const written = new Set<string>();
  for (const e of graph.edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a !== undefined && b !== undefined) written.add(key(a, b));
  }
  const seen = new Set<string>();
  const meaning: [number, number][] = [];
  for (const [id, i] of index) {
    const near = new Set<number>();
    for (const other of closest(id)) {
      const j = index.get(other);
      if (j === undefined || j === i) continue;
      near.add(j);
      if (near.size === count) break;
    }
    for (const j of near) {
      const pair = key(i, j);
      if (written.has(pair) || seen.has(pair)) continue;
      seen.add(pair);
      meaning.push(i < j ? [i, j] : [j, i]);
    }
  }
  meaning.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { ...graph, meaning };
}

/**
 * EMBED-021: the nodes of the local graph around `focus`: those within `depth`
 * links of it, written (in either direction) or by meaning.
 */
export function localNodes(graph: NotesGraph, focus: string, depth: number): Set<string> {
  const near = new Map<string, Set<string>>();
  const ids = new Set(graph.nodes.map((n) => n.id));
  const join = (a: string, b: string): void => {
    if (a === b || !ids.has(a) || !ids.has(b)) return;
    near.set(a, (near.get(a) ?? new Set()).add(b));
    near.set(b, (near.get(b) ?? new Set()).add(a));
  };
  for (const e of graph.edges) join(e.from, e.to);
  for (const [a, b] of graph.meaning ?? []) join(graph.nodes[a]?.id ?? '', graph.nodes[b]?.id ?? '');
  const shown = new Set(ids.has(focus) ? [focus] : []);
  let ring = [...shown];
  for (let d = 0; d < depth && ring.length; d++) {
    const next: string[] = [];
    for (const id of ring) for (const other of near.get(id) ?? []) if (!shown.has(other)) (shown.add(other), next.push(other));
    ring = next;
  }
  return shown;
}
