/**
 * The graph of the links between the notes of a folder (FOLDER-034,
 * FOLDER-035), as the data of the relations view of semantic-atlas (MIT):
 * drawn in the atlas window (src/folder/atlas/window.ts), its layout computed
 * by its engine (WebAssembly) on the device. Links to notes not written yet
 * lead to notes of their own, drawn hollow; opening one offers to create it
 * (FOLDER-005).
 */
import type { EdgeInput, RelationsData } from '@semanticatlas/pwo';
import { noteName } from './vault';

/** The notes as nodes named by their file name; links between them, and links to notes that do not exist yet, from them. */
export function notesGraphData(notes: string[], links: { from: string; to: string }[], unresolved: Map<string, { from: string }[]>): RelationsData {
  const shown = new Set(notes);
  const edges: EdgeInput[] = links.filter((l) => shown.has(l.from) && shown.has(l.to)).map((l) => ({ from: l.from, to: l.to, kind: 'link', count: 1 }));
  for (const [target, froms] of unresolved) {
    const counts = new Map<string, number>();
    for (const { from } of froms) if (shown.has(from)) counts.set(from, (counts.get(from) ?? 0) + 1);
    for (const [from, count] of counts) edges.push({ from, to: target, kind: 'unresolved', count });
  }
  return { nodes: notes.map((id) => ({ id, label: noteName(id) })), edges };
}
