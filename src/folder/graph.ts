/**
 * The graph of the links between the notes of a folder (FOLDER-034,
 * FOLDER-035), as the data of the relations view of semantic-atlas (MIT):
 * drawn in the atlas window (src/folder/atlas/window.ts), its layout computed
 * by its engine (WebAssembly) on the device. Links to notes not written yet
 * lead to notes of their own, drawn hollow; opening one offers to create it
 * (FOLDER-005). EMBED-019: on request, the files the notes insert or link
 * to are nodes too, of kind `attachment`.
 */
import type { EdgeInput, RelationsData } from '@semanticatlas/pwo';
import { basename, findPath } from '../fs/path';
import { noteName } from './vault';

/** A node of the graph: a note, or (EMBED-019) a file inserted in the notes or linked from them. */
export type GraphNode = RelationsData['nodes'][number] & { kind?: 'attachment' };
export type NotesGraph = Omit<RelationsData, 'nodes'> & { nodes: GraphNode[] };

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
