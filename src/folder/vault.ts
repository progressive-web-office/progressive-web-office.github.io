/**
 * Folders of linked Markdown notes (FOLDER-005): names, aliases, backlinks,
 * and links kept up to date when a note is renamed — on the index of the
 * notes (FOLDER-025), so that a folder of thousands of notes stays quick.
 */
import { readText, relative, resolve, walk, type Entry, type StorageNoteIndex, type StorageProvider } from '../fs';
import { noteName, renameWikiLinks, resolveNote } from '../document/wiki-links';
import { renameTag } from './tags';
import { NoteIndex } from './note-index';

export const isNote = (path: string): boolean => /\.(md|markdown)$/i.test(path);

export class NoteVault {
  readonly index: NoteIndex;
  private ready: Promise<void> | undefined;
  /** The files of the folder as the panel listed them, for the next reading. */
  private listing: Entry[] | undefined;

  constructor(private readonly provider: StorageProvider) {
    this.index = new NoteIndex(provider);
  }

  /**
   * Bring the index up to date with the folder (only the notes changed since
   * are read); `progress` tells how far the reading is.
   */
  sync(progress?: (done: number, total: number) => void, entries = this.listing): Promise<void> {
    this.ready = (async () => {
      const notes: { path: string; size?: number; modified?: number; stamp?: string }[] = [];
      const add = (e: Entry): void => {
        if (e.kind === 'file' && isNote(e.path)) notes.push({ path: e.path, ...(e.size !== undefined ? { size: e.size } : {}), ...(e.lastModified !== undefined ? { modified: e.lastModified } : {}), ...(e.stamp !== undefined ? { stamp: e.stamp } : {}) });
      };
      // The files listed by the caller, or listed here.
      if (entries) entries.forEach(add);
      else for await (const e of walk(this.provider, '', { maxDepth: 32, maxEntries: 100_000 })) add(e);
      await this.index.update(notes, progress);
    })();
    return this.ready;
  }

  /**
   * The files of the folder, listed again: read from them when next needed —
   * a folder of a server (a repository, WebDAV) is read only then, not each
   * of its notes as soon as it is opened.
   */
  listed(entries: Entry[]): void {
    this.listing = entries;
    if (!this.started) this.ready = undefined;
  }

  /** Whether the notes were read once (then kept up to date at once). */
  get started(): boolean {
    return this.ready !== undefined;
  }

  /** The index as last brought up to date (brought up to date first, the first time). */
  async indexed(): Promise<NoteIndex> {
    await (this.ready ?? this.sync());
    return this.index;
  }

  /** A note was saved or changed here: read it again. */
  async changed(path: string): Promise<void> {
    if (isNote(path)) await this.index.refresh(path);
  }

  async text(path: string): Promise<string> {
    return readText(this.provider, path).catch(() => '');
  }

  /** EMBED-012: what the storage's own index answers; undefined when it has no such call, answers null, or fails. */
  private async fromStorage<K extends keyof StorageNoteIndex>(call: K, ...args: Parameters<NonNullable<StorageNoteIndex[K]>>): Promise<NonNullable<Awaited<ReturnType<NonNullable<StorageNoteIndex[K]>>>> | undefined> {
    const fn = this.provider.noteIndex?.[call] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (!fn) return undefined;
    try {
      return ((await fn.apply(this.provider.noteIndex, args)) ?? undefined) as never;
    } catch {
      return undefined;
    }
  }

  /** The note a `[[target]]` written in `from` points to. */
  async resolve(target: string, from: string): Promise<string | undefined> {
    return (await this.resolver())(target, from);
  }

  /** What resolves links at once: EMBED-012, by the names listed and the aliases of the storage, without reading the notes. */
  async resolver(): Promise<(target: string, from: string) => string | undefined> {
    const listing = this.listing;
    const aliases = listing && (await this.fromStorage('aliases'));
    if (aliases && listing) {
      const byNote = new Map<string, string[]>();
      for (const a of aliases) byNote.set(a.path, [...(byNote.get(a.path) ?? []), a.alias]);
      const notes = listing.filter((e) => e.kind === 'file' && isNote(e.path)).map((e) => e.path);
      return (target, from) => resolveNote(target, notes, from, byNote);
    }
    const index = await this.indexed();
    return (target, from) => index.resolve(target, from);
  }

  async propertyValues(name: string): Promise<{ value: string; notes: string[] }[]> {
    const supplied = await this.fromStorage('propertyValues', name);
    if (supplied) return supplied;
    const index = await this.indexed();
    const values = new Map<string, Set<string>>();
    for (const path of index.notes()) {
      for (const [key, , raw] of index.entry(path)?.props ?? []) {
        if (key !== name || raw === null || raw === '') continue;
        const value = String(raw);
        if (!values.has(value)) values.set(value, new Set());
        values.get(value)!.add(path);
      }
    }
    return [...values].map(([value, paths]) => ({ value, notes: [...paths] }));
  }

  /** The tags of each note: EMBED-012, from the storage's graph when it gives them, else from the notes read. */
  async tagsByNote(): Promise<(path: string) => string[]> {
    const graph = await this.fromStorage('graph');
    if (graph) {
      const tags = new Map(graph.nodes.filter((n) => n.kind === 'note').map((n) => [n.path, n.tags ?? []]));
      return (path) => tags.get(path) ?? [];
    }
    const index = await this.indexed();
    return (path) => index.entry(path)?.tags ?? [];
  }

  /** Notes that link to `path`, with the words around the link. */
  async backlinks(path: string): Promise<{ from: string; context: string }[]> {
    const kept = await this.fromStorage('backlinks', path);
    if (kept) return kept.flatMap((b) => (b.contexts.length ? b.contexts.map((context) => ({ from: b.path, context })) : [{ from: b.path, context: '' }]));
    return (await this.indexed()).backlinks(path);
  }

  /** EMBED-012: the notes naming `path` without a link, from the storage's index; undefined without one. */
  async mentions(path: string): Promise<{ from: string; context: string }[] | undefined> {
    const kept = await this.fromStorage('mentions', path);
    return kept?.flatMap((b) => (b.contexts.length ? b.contexts.map((context) => ({ from: b.path, context })) : [{ from: b.path, context: '' }]));
  }

  /**
   * EMBED-018: the notes using the file at `path` (a picture, an embed, a
   * link): the host's answer when it keeps the files, undefined when it cannot
   * tell; else from the notes read, `files` being the files of the folder.
   */
  async notesUsing(path: string, files: readonly string[]): Promise<string[] | undefined> {
    const host = this.provider.insertedFiles;
    if (host) {
      const uses = await host.uses(path).catch(() => null);
      return uses ? [...new Set(uses.map((u) => u.path))] : undefined;
    }
    return (await this.indexed()).notesUsing(path, files);
  }

  /**
   * EMBED-019: the files (not notes) the notes insert or link to, each linked
   * from the notes using it, for the graph; `files` are the files of the
   * folder. From the storage's graph with its files when it gives them, only
   * those of `files` (an older host gives them as written); else from the
   * notes read, resolved as their pictures are.
   */
  async attachments(files: readonly string[]): Promise<{ from: string; to: string }[]> {
    const graph = await this.fromStorage('graph', { attachments: true });
    if (!graph) return (await this.indexed()).fileLinks(files);
    const held = new Set(files.filter((p) => !/\.(md|markdown|base|canvas)$/i.test(p)));
    const seen = new Set<string>();
    const out: { from: string; to: string }[] = [];
    for (const [a, b] of graph.edges) {
      const from = graph.nodes[a];
      const to = graph.nodes[b];
      const key = `${a} ${b}`;
      if (from?.kind !== 'note' || to?.kind !== 'attachment' || !held.has(to.path) || seen.has(key)) continue;
      seen.add(key);
      out.push({ from: from.path, to: to.path });
    }
    return out;
  }

  /** The notes, in path order: EMBED-012, as listed when the storage gives the graph; else as indexed. */
  async notePaths(listed?: string[]): Promise<string[]> {
    const supplied = await this.fromStorage('notes');
    if (supplied || listed) return supplied ?? listed!;
    if (this.provider.noteIndex?.graph && this.listing)
      return this.listing.filter((e) => e.kind === 'file' && isNote(e.path)).map((e) => e.path).sort((a, b) => a.localeCompare(b));
    return (await this.indexed()).notes();
  }

  /** EMBED-012: the aliases of a note, from the storage's index when it gives them, else from the notes read. */
  async aliasesOf(path: string): Promise<string[]> {
    const all = await this.fromStorage('aliases');
    if (all) return all.filter((a) => a.path === path).map((a) => a.alias);
    return (await this.indexed()).entry(path)?.aliases ?? [];
  }

  /** EMBED-012: the notes holding `query`, from the storage's index; undefined without one. */
  async search(query: string): Promise<{ path: string; snippets: string[] }[] | undefined> {
    return this.fromStorage('search', query);
  }

  /** Links to notes not written yet, by the name written (FOLDER-018). */
  async unresolved(): Promise<Map<string, { from: string }[]>> {
    const graph = await this.fromStorage('graph');
    if (!graph) return (await this.indexed()).unresolved();
    const out = new Map<string, { from: string }[]>();
    for (const [a, b] of graph.edges) {
      const from = graph.nodes[a];
      const to = graph.nodes[b];
      if (from?.kind === 'note' && to?.kind === 'missing') out.set(to.path, [...(out.get(to.path) ?? []), { from: from.path }]);
    }
    return out;
  }

  /** Notes of each tag, the most used first (FOLDER-017). */
  async tags(): Promise<Map<string, string[]>> {
    return (await this.indexed()).tags();
  }

  /** Rename a tag in the notes holding it; returns the notes changed. */
  async renameTag(from: string, to: string): Promise<string[]> {
    const index = await this.indexed();
    const changed: string[] = [];
    for (const n of index.notesWithTag(from)) {
      const { text, count } = renameTag(await this.text(n), from, to);
      if (!count) continue;
      await this.provider.write(n, new Blob([text]));
      await index.refresh(n);
      changed.push(n);
    }
    return changed;
  }

  /** Notes related to `path` (FOLDER-019). */
  async related(path: string, max = 10): Promise<{ path: string; tags: string[]; linked: boolean }[]> {
    return (await this.indexed()).related(path, max);
  }

  /** Links between the notes, each once (FOLDER-018). */
  async links(): Promise<{ from: string; to: string }[]> {
    const graph = await this.fromStorage('graph');
    if (!graph) return (await this.indexed()).links();
    // EMBED-012: the links between notes of the storage's graph, each once.
    const seen = new Set<string>();
    const out: { from: string; to: string }[] = [];
    for (const [a, b] of graph.edges) {
      const from = graph.nodes[a];
      const to = graph.nodes[b];
      const key = `${a} ${b}`;
      if (from?.kind !== 'note' || to?.kind !== 'note' || seen.has(key)) continue;
      seen.add(key);
      out.push({ from: from.path, to: to.path });
    }
    return out;
  }

  /**
   * After `from` was renamed to `to`: rewrite the wiki links naming it in the
   * notes writing them; returns the notes changed (`skip` is left alone).
   */
  async renameLinks(from: string, to: string, skip?: string): Promise<string[]> {
    const oldName = noteName(from);
    const newName = noteName(to);
    const index = await this.indexed();
    const changed = new Set<string>();
    if (oldName !== newName) {
      for (const n of index.notesLinkingName(oldName)) {
        if (n === skip) continue;
        const { text, count } = renameWikiLinks(await this.text(n), oldName, newName);
        if (!count) continue;
        await this.provider.write(n, new Blob([text]));
        await index.refresh(n);
        changed.add(n);
      }
    }
    // FOLDER-031: relative Markdown links to the note, encoded or not, follow it.
    const file = from.split('/').pop()!.toLowerCase();
    for (const n of index.notes()) {
      if (n === skip || n === to || n === from) continue;
      const before = await this.text(n).catch(() => '');
      if (!before.toLowerCase().includes(file) && !before.toLowerCase().includes(encodeURI(file).toLowerCase())) continue;
      const { text, count } = renameMarkdownLinks(before, n, from, to);
      if (!count) continue;
      await this.provider.write(n, new Blob([text]));
      await index.refresh(n);
      changed.add(n);
    }
    return [...changed];
  }
}

/**
 * FOLDER-031: the relative Markdown links of the note at `notePath` pointing
 * to `from`, rewritten to point to `to` (encoded as they were written).
 */
export function renameMarkdownLinks(text: string, notePath: string, from: string, to: string): { text: string; count: number } {
  let count = 0;
  const out = text.replace(/(\]\()(<[^>\n]+>|[^)\s]+)((?:\s+"[^"]*")?\))/g, (all, open: string, href: string, close: string) => {
    const angle = href.startsWith('<');
    const raw = angle ? href.slice(1, -1) : href;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('#')) return all;
    const hash = raw.indexOf('#');
    const path = hash >= 0 ? raw.slice(0, hash) : raw;
    const sub = hash >= 0 ? raw.slice(hash) : '';
    let decoded = path;
    try {
      decoded = decodeURI(path);
    } catch {
      /* written as it is */
    }
    let target: string;
    try {
      target = resolve(notePath, decoded);
    } catch {
      return all;
    }
    if (target !== from) return all;
    count++;
    const rel = relative(notePath, to);
    const written = angle ? `<${rel}>` : decoded !== path || /\s/.test(rel) ? encodeURI(rel) : rel;
    return `${open}${angle ? written : written}${sub}${close}`;
  });
  return { text: out, count };
}

export { noteName };
