/**
 * ATLAS-001..ATLAS-008: the notes of a folder as the neutral data of
 * semantic-atlas — what PWO reads with its own tools (its index of notes,
 * its front matter and wiki links) handed over as plain data.
 */
import type { NoteEntry } from '../note-index';
import { noteName } from '../vault';
import { parseFrontMatter } from '../../document/frontmatter';

export interface AtlasNote {
  bytes: number;
  taskStates: string[];
  id: string;
  title: string;
  aliases: string[];
  folder: string;
  tags: string[];
  dates: { modified?: number };
  dateSources?: { modified?: 'filesystem' };
  properties: Record<string, unknown>;
  text: string;
  sections: { kind: 'heading'; start: number; end: number; heading: string; level: number }[];
  linkSpans: [];
}

export interface AtlasEdge {
  from: string;
  to: string;
  kind: 'link' | 'unresolved';
  count: number;
}

const folderOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** The text without its front matter, and its headings as sections (from each heading to the next). */
export function noteBody(text: string): { text: string; sections: AtlasNote['sections'] } {
  const body = parseFrontMatter(text).body;
  const heads = [...body.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t#]*$/gm)];
  const sections = heads.map((m, i) => ({
    kind: 'heading' as const,
    start: m.index,
    end: i + 1 < heads.length ? heads[i + 1]!.index : body.length,
    heading: m[2]!.trim(),
    level: m[1]!.length,
  }));
  return { text: body, sections };
}

/** One note, from its entry in the index and its text. */
export function atlasNote(entry: NoteEntry, text: string): AtlasNote {
  const { text: body, sections } = noteBody(text);
  const properties: Record<string, unknown> = {};
  for (const [key, , value] of entry.props) {
    const before = properties[key];
    properties[key] = before === undefined ? value : Array.isArray(before) ? [...before, value] : [before, value];
  }
  return {
    id: entry.path,
    bytes: entry.size ?? new TextEncoder().encode(text).length,
    taskStates: entry.tasks.map(([, , done]) => done ? 'x' : ' '),
    title: noteName(entry.path),
    aliases: [...entry.aliases],
    folder: folderOf(entry.path),
    tags: [...entry.tags],
    dates: entry.modified ? { modified: entry.modified } : {},
    ...(entry.modified ? { dateSources: { modified: 'filesystem' as const } } : {}),
    properties,
    text: body,
    sections,
    linkSpans: [],
  };
}

/** The links between notes, and links to notes not written yet, counted by pair. */
export function atlasEdges(notes: readonly string[], links: readonly { from: string; to: string }[], unresolved: ReadonlyMap<string, readonly { from: string }[]>): AtlasEdge[] {
  const shown = new Set(notes);
  const out: AtlasEdge[] = links.filter((l) => shown.has(l.from) && shown.has(l.to) && l.from !== l.to).map((l) => ({ from: l.from, to: l.to, kind: 'link', count: 1 }));
  for (const [target, froms] of unresolved) {
    const counts = new Map<string, number>();
    for (const { from } of froms) if (shown.has(from)) counts.set(from, (counts.get(from) ?? 0) + 1);
    for (const [from, count] of counts) out.push({ from, to: target, kind: 'unresolved', count });
  }
  return out;
}

/** ATLAS-008: the folder and the first tag of each note, for the structure report. */
export function structureInput(notes: readonly AtlasNote[]): { folders: Record<string, string>; tags: Record<string, string | null> } {
  const folders: Record<string, string> = {};
  const tags: Record<string, string | null> = {};
  for (const n of notes) {
    folders[n.id] = n.folder;
    tags[n.id] = n.tags[0] ?? null;
  }
  return { folders, tags };
}

/** ATLAS-006: what the explorer can colour the notes by. */
export type ColourBy = 'group' | 'folder' | 'tag' | 'modified' | 'links';

/** The value of each note for a variable (a category, or a number for dates and links). */
export function variableOf(notes: readonly AtlasNote[], by: ColourBy, groupOf: (id: string) => string | undefined, linkCount: (id: string) => number): (string | null)[] | number[] {
  switch (by) {
    case 'group':
      return notes.map((n) => groupOf(n.id) ?? null);
    case 'folder':
      return notes.map((n) => n.folder || '/');
    case 'tag':
      return notes.map((n) => n.tags[0] ?? null);
    case 'modified':
      return notes.map((n) => n.dates.modified ?? Number.NaN);
    case 'links':
      return notes.map((n) => linkCount(n.id));
  }
}
