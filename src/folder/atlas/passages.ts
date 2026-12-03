/**
 * ATLAS-025, ATLAS-026, ATLAS-030: the passages of documents — each document,
 * its sections (from a heading to the next, or a slide, a sheet, a page) and
 * their paragraphs — as the items of the atlas. Their identifiers come from
 * the SHA-256 of the document's content, so that an unchanged document,
 * wherever it is, keeps its analysis in this browser.
 */
import type { AtlasNote } from './input';
import type { DocumentText, Place } from './documents';

export type Level = 'documents' | 'sections' | 'paragraphs';
export const LEVELS: readonly Level[] = ['documents', 'sections', 'paragraphs'];

export interface Passage {
  id: string;
  kind: 'document' | 'section' | 'paragraph';
  /** The path of its document in the folder, and its title. */
  path: string;
  document: string;
  /** The SHA-256 of the document's content (hexadecimal). */
  sha: string;
  title: string;
  /** Its headings, the outermost first. */
  headings: string[];
  text: string;
  place: Place;
}

export interface DocumentPassages {
  document: Passage;
  sections: Passage[];
  paragraphs: Passage[];
}

/** ATLAS-030: the SHA-256 of a document's content, as hexadecimal. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A paragraph shorter than this (in words) is left out: too short to say anything by itself. */
const MIN_WORDS = 4;
const words = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** The first words of a passage, as its label. */
export const firstWords = (s: string, n = 8): string => {
  const w = s.trim().split(/\s+/);
  return w.length > n ? `${w.slice(0, n).join(' ')}…` : s.trim();
};

/** ATLAS-025: a document divided into its sections and their paragraphs. */
export function documentPassages(doc: DocumentText, sha: string): DocumentPassages {
  const base = { path: doc.path, document: doc.title, sha };
  const sections: Passage[] = [];
  const paragraphs: Passage[] = [];
  const stack: { level: number; text: string }[] = [];
  let current: { heading: string; headings: string[]; place: Place; texts: string[] } | undefined;
  const close = (): void => {
    if (!current || (!current.texts.length && !current.heading)) return;
    const body = current.texts.join('\n\n');
    sections.push({ ...base, id: `${sha}#s${sections.length}`, kind: 'section', title: current.heading || doc.title, headings: current.headings, text: current.heading ? `${current.heading}\n\n${body}` : body, place: current.place });
  };
  for (const u of doc.units) {
    if (u.level) {
      close();
      while (stack.length && stack[stack.length - 1]!.level >= u.level) stack.pop();
      stack.push({ level: u.level, text: u.text });
      current = { heading: u.text, headings: stack.map((s) => s.text), place: u.place, texts: [] };
      continue;
    }
    // Text before the first heading: a section of its own, named after the document.
    current ??= { heading: '', headings: [], place: u.place, texts: [] };
    current.texts.push(u.text);
    if (words(u.text) >= MIN_WORDS) paragraphs.push({ ...base, id: `${sha}#p${paragraphs.length}`, kind: 'paragraph', title: firstWords(u.text), headings: current.headings, text: u.text, place: u.place });
  }
  close();
  const text = doc.units.map((u) => u.text).join('\n\n');
  return { document: { ...base, id: sha, kind: 'document', title: doc.title, headings: [], text, place: doc.units[0]?.place ?? { kind: 'block', index: 0 } }, sections, paragraphs };
}

/** The items of a level, from the passages of every document. */
export function passagesOf(docs: readonly DocumentPassages[], level: Level): Passage[] {
  return docs.flatMap((d) => (level === 'documents' ? [d.document] : level === 'sections' ? d.sections : d.paragraphs));
}

/** A passage as an item of semantic-atlas: its document as its folder (so that it is coloured by document), its headings as context. */
export function passageNote(p: Passage): AtlasNote {
  const context = p.headings.join(' › ');
  // A section or a paragraph carries its headings as the context of its passages; a document is cut by the component.
  const sections: AtlasNote['sections'] = p.kind !== 'document' && context ? [{ kind: 'heading', start: 0, end: p.text.length, heading: context, level: 1 }] : [];
  return {
    id: p.id,
    bytes: new TextEncoder().encode(p.text).length,
    taskStates: [],
    title: p.kind === 'document' ? p.title : p.kind === 'section' ? `${p.title} — ${p.document}` : p.title,
    aliases: [],
    folder: p.path,
    tags: [],
    dates: {},
    properties: { document: p.document, ...(context ? { section: context } : {}) },
    text: p.text,
    sections,
    linkSpans: [],
  };
}

/** What to search for in the document to open it at a passage: its first words, as written. */
export function passageQuery(p: Passage): string | undefined {
  if (p.kind === 'document') return undefined;
  const line = (p.kind === 'section' ? p.text.split('\n\n')[0]! : p.text).trim();
  return line.length > 60 ? line.slice(0, 60).replace(/\s+\S*$/, '') : line;
}
