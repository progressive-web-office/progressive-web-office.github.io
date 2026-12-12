/**
 * EMBED-004 to EMBED-006: the vault of a host application (the Ardoisix
 * desktop and mobile applications) as PWO's folder. The host keeps the notes:
 * it names them by opaque identifiers, checks every write against the
 * revision it was based on, and renames, duplicates and deletes them itself.
 * This provider speaks the host's notebook contract, so that nothing is
 * written past the host and a newer revision is never overwritten.
 */
import { sha256Hex } from '../fs/hash';
import { basename, dirname, extname, normalize } from '../fs/path';
import { FsError, type Entry, type StorageFileDeleted, type StorageFileRenamed, type StorageFiles, type StorageFileWritten, type StorageModels, type StorageMoved, type StorageNoteIndex, type StorageProvider } from '../fs/types';
import { t } from '../i18n';

/** An answer of the host: `kind` says what happened. */
export type HostOutcome =
  | { kind: 'opened'; noteId: string; path: string; source: string; revision: string }
  | { kind: 'stat'; noteId: string; path: string; revision: string }
  | { kind: 'saved'; revision: string }
  | { kind: 'created'; noteId?: string; path: string; revision?: string }
  | { kind: 'renamed'; noteId?: string; path: string; revision?: string }
  | { kind: 'deleted'; noteId?: string; path: string; notes?: number }
  | { kind: 'exists'; noteId?: string; path: string }
  | { kind: 'conflict' | 'refused' | 'invalid' | 'failed' };

/** The notebook contract of a host application (the Ardoisix host, `createTauriHost`). */
export interface NotebookHost {
  /**
   * The notes: Markdown, bases and canvases. EMBED-011: `stamp`, when given,
   * changes whenever the note changes (compared for equality, within a session).
   */
  list(): Promise<{ noteId: string; path: string; stamp?: string }[]>;
  listFolders(): Promise<string[]>;
  /** EMBED-012: the host's own index of the notes, if it keeps one. */
  index?: StorageNoteIndex;
  /** EMBED-014: the models it gets for the meaning of the notes. */
  models?: StorageModels;
  /**
   * EMBED-016 to EMBED-018: the files inserted in the notes (pictures, sounds,
   * videos, PDF); EMBED-020: every file that is not a note, renamed and moved
   * by `rename` when the host gives it.
   */
  files?: StorageFiles;
  read(noteId: string): Promise<HostOutcome>;
  statNote(noteId: string): Promise<HostOutcome>;
  write(change: { noteId: string; baseRevision: string; source: string }): Promise<HostOutcome>;
  createAt(path: string): Promise<HostOutcome>;
  createFolder(path: string): Promise<HostOutcome>;
  /** A folder renamed in its parent folder. */
  renameFolder(path: string, name: string): Promise<HostOutcome>;
  /** A folder deleted with everything below it. */
  deleteFolder(path: string): Promise<HostOutcome>;
  /** A note renamed in its folder: `name` is the file name without its extension. */
  renameNote(change: { noteId: string; baseRevision: string; name: string }): Promise<HostOutcome>;
  deleteNote(change: { noteId: string; baseRevision: string }): Promise<HostOutcome>;
}

const REQUIRED = ['list', 'listFolders', 'read', 'statNote', 'write', 'createAt', 'createFolder', 'renameFolder', 'deleteFolder', 'renameNote', 'deleteNote'] as const;

export function isNotebookHost(value: unknown): value is NotebookHost {
  return !!value && typeof value === 'object' && REQUIRED.every((m) => typeof (value as Record<string, unknown>)[m] === 'function');
}

/** The files the host keeps as notes. */
const NOTE_EXTENSIONS = ['.md', '.base', '.canvas'];
export const isNotePath = (path: string): boolean => NOTE_EXTENSIONS.includes(extname(path));

/** The host could not do what was asked (its storage, or the bridge to it, failed). */
export class HostFailure extends Error {
  constructor(
    readonly path: string,
    message = `The vault could not complete the change of ${path}.`,
  ) {
    super(message);
    this.name = 'HostFailure';
  }
}

export const HOST_VAULT_ID = 'host:vault';

export class HostVaultProvider implements StorageProvider {
  readonly id = HOST_VAULT_ID;
  readonly capabilities = { write: true, persistentAccess: true };
  /** EMBED-012: the calls of the host's index, its paths written as the vault's. */
  readonly noteIndex: StorageNoteIndex | undefined;
  readonly models: StorageModels | undefined;
  /** EMBED-016 to EMBED-018: the host's inserted files, when it gives all their calls; paths written as the vault's. */
  readonly insertedFiles: StorageFiles | undefined;
  /** EMBED-017: the inserted files, as last listed. */
  private inserted = new Set<string>();
  /** The SHA-256 of each inserted file opened for editing: the base of its save. */
  private readonly fileBases = new Map<string, string>();
  /** Note identifiers by path, as last listed. */
  private notes: Map<string, string> | undefined;
  private folders = new Set<string>();
  /** The revision of each note as last read or written here: the base of its next write. */
  private readonly known = new Map<string, string>();
  /** The revision the draft of each edited note comes from; reading the note for something else (the index) does not change it. */
  private readonly edited = new Map<string, string>();

  constructor(
    readonly host: NotebookHost,
    readonly label: string,
  ) {
    this.noteIndex = hostIndex(host.index);
    const models = host.models;
    this.models = models && typeof models.ensure === 'function' && typeof models.read === 'function' ? models : undefined;
    // A file written or deleted there, by PWO, is listed again.
    this.insertedFiles = hostFiles(host.files, () => this.invalidate());
  }

  /** The notes as last listed, kept while they are listed again. */
  private listed = new Map<string, string>();
  /** EMBED-011: the stamps of the notes, as last listed. */
  private stamps = new Map<string, string>();
  /** Grows with every change: a listing begun before one is not kept. */
  private changes = 0;

  /** The notes and folders, listed again after any change. */
  private async index(): Promise<Map<string, string>> {
    while (!this.notes) {
      const at = this.changes;
      // EMBED-017: the inserted files too; the notes are listed even when the files cannot be.
      const [notes, folders, files] = await Promise.all([this.host.list(), this.host.listFolders(), this.insertedFiles ? this.insertedFiles.list().catch(() => []) : []]);
      if (at !== this.changes) continue;
      this.notes = this.listed = new Map(notes.map((n) => [normalize(n.path), n.noteId]));
      this.stamps = new Map(notes.flatMap((n) => (typeof n.stamp === 'string' ? [[normalize(n.path), n.stamp] as const] : [])));
      this.folders = new Set(folders.map(normalize).filter(Boolean));
      this.inserted = new Set(files.flatMap((f) => (typeof f === 'string' ? cleanPath(f) : [])).filter((p) => !isNotePath(p) && !this.notes!.has(p)));
      // The folders holding notes or files, even when the host does not list them.
      for (const path of [...this.notes.keys(), ...this.inserted]) for (let d = dirname(path); d; d = dirname(d)) this.folders.add(d);
    }
    return this.notes;
  }

  /** The vault changed, here or in the host (EMBED-010): list it again when next needed. */
  invalidate(): void {
    this.changes++;
    this.notes = undefined;
  }

  /** List again after a change that succeeded; when the host cannot, the next call tries again. */
  private async relist(): Promise<void> {
    await this.index().catch(() => undefined);
  }

  /** The notes, as last listed (EMBED-007). */
  paths(): string[] {
    return [...this.listed.keys()].sort((a, b) => a.localeCompare(b));
  }

  noteId(path: string): string | undefined {
    return this.listed.get(normalize(path));
  }

  private async idOf(path: string): Promise<string> {
    const id = (await this.index()).get(normalize(path));
    if (!id) throw new FsError('NotFound', path);
    return id;
  }

  /** The base of a write: the revision read here, else the host's current one. */
  private async base(path: string, noteId: string): Promise<string> {
    const seen = this.known.get(path);
    if (seen !== undefined) return seen;
    const stat = await this.host.statNote(noteId);
    if (stat.kind !== 'stat') throw this.failure(stat, path);
    return stat.revision;
  }

  /** The error for an answer that is not the one hoped for. */
  private failure(outcome: HostOutcome, path: string): Error {
    switch (outcome.kind) {
      case 'conflict':
        return new FsError('Conflict', path, `${path} changed in the vault since it was opened.`);
      case 'refused':
        return new FsError('Permission', path, `The vault refused to change ${path}.`);
      case 'exists':
        return new FsError('Exists', path);
      case 'invalid':
        return new FsError('Invalid', path);
      default:
        return new HostFailure(path);
    }
  }

  async list(path: string): Promise<Entry[]> {
    const dir = normalize(path);
    const notes = await this.index();
    if (dir && !this.folders.has(dir)) throw new FsError('NotFound', path);
    const dirs = [...this.folders].filter((d) => dirname(d) === dir).sort((a, b) => a.localeCompare(b));
    const files = [...notes.keys(), ...this.inserted].filter((p) => dirname(p) === dir).sort((a, b) => a.localeCompare(b));
    return [...dirs.map((p): Entry => ({ name: basename(p), path: p, kind: 'directory' })), ...files.map((p): Entry => ({ name: basename(p), path: p, kind: 'file', ...(this.stamps.has(p) ? { stamp: this.stamps.get(p)! } : {}) }))];
  }

  /** EMBED-017: an inserted file of the vault, as last listed (a note is not one). */
  private isInserted(path: string): boolean {
    return !!this.insertedFiles && this.inserted.has(path);
  }

  /** EMBED-017: the host asks the user before deleting an inserted file. */
  asksBeforeRemoving(path: string): boolean {
    try {
      return this.isInserted(normalize(path));
    } catch {
      return false;
    }
  }

  /**
   * EMBED-017: the bytes of an inserted file. EMBED-020: a file listed that
   * the host does not give (a document such as .docx) is `Unreadable`.
   */
  private async readFile(path: string): Promise<Uint8Array> {
    const bytes = await this.insertedFiles!.read(path);
    if (!bytes) throw new FsError('Unreadable', path, t('host.fileUnreadable', { name: basename(path) }));
    return bytes;
  }

  async read(path: string): Promise<Blob> {
    const p = normalize(path);
    await this.index();
    if (this.isInserted(p)) return new Blob([(await this.readFile(p)) as BlobPart]);
    const outcome = await this.host.read(await this.idOf(p));
    if (outcome.kind !== 'opened') throw this.failure(outcome, p);
    this.known.set(p, outcome.revision);
    return new Blob([outcome.source], { type: 'text/markdown' });
  }

  async write(path: string, data: Blob): Promise<void> {
    const p = normalize(path);
    if (!isNotePath(p)) {
      if (!this.insertedFiles) throw new FsError('ReadOnly', p, `The vault keeps notes only: ${p}`);
      // EMBED-017: an inserted file, replaced over its current bytes, or made.
      await this.index();
      const current = this.isInserted(p) ? await this.insertedFiles.read(p) : null;
      return this.writeFile(p, data, current ? await sha256Hex(current) : undefined);
    }
    let noteId = (await this.index()).get(p);
    if (!noteId) {
      const created = await this.host.createAt(p);
      this.invalidate();
      if (created.kind !== 'created' || !created.noteId) throw this.failure(created, p);
      noteId = created.noteId;
      if (created.revision !== undefined) this.known.set(p, created.revision);
      await this.relist();
    }
    await this.commit(p, noteId, await this.base(p, noteId), await data.text());
  }

  /** EMBED-017: an inserted file written through the host, over the bytes of `base` (their SHA-256) or made anew. */
  private async writeFile(path: string, data: Blob, base: string | undefined): Promise<void> {
    const bytes = new Uint8Array(await data.arrayBuffer());
    const outcome = await this.insertedFiles!.write(path, bytes, base);
    if (outcome.kind !== 'saved') throw fileFailure(outcome, path);
    if (this.fileBases.has(path)) this.fileBases.set(path, await sha256Hex(bytes));
    this.invalidate();
    await this.relist();
  }

  private async commit(path: string, noteId: string, baseRevision: string, source: string): Promise<void> {
    const outcome = await this.host.write({ noteId, baseRevision, source });
    if (outcome.kind !== 'saved') throw this.failure(outcome, path);
    this.known.set(path, outcome.revision);
  }

  async openForEditing(path: string): Promise<Blob> {
    const p = normalize(path);
    await this.index();
    if (this.isInserted(p)) {
      const bytes = await this.readFile(p);
      this.fileBases.set(p, await sha256Hex(bytes));
      return new Blob([bytes as BlobPart]);
    }
    const outcome = await this.host.read(await this.idOf(p));
    if (outcome.kind !== 'opened') throw this.failure(outcome, p);
    this.known.set(p, outcome.revision);
    this.edited.set(p, outcome.revision);
    return new Blob([outcome.source], { type: 'text/markdown' });
  }

  async saveEdited(path: string, data: Blob): Promise<void> {
    const p = normalize(path);
    // EMBED-017: an inserted file is replaced only over the bytes it was opened with.
    const fileBase = this.fileBases.get(p);
    if (fileBase !== undefined && this.insertedFiles) return this.writeFile(p, data, fileBase);
    const base = this.edited.get(p);
    if (base === undefined) await this.write(p, data);
    else await this.commit(p, await this.idOf(p), base, await data.text());
    this.edited.set(p, this.known.get(p)!);
  }

  async updateExisting(path: string, transform: (current: Blob) => Promise<Blob>): Promise<void> {
    const p = normalize(path);
    const noteId = await this.idOf(p);
    const opened = await this.host.read(noteId);
    if (opened.kind !== 'opened') throw this.failure(opened, p);
    const next = await transform(new Blob([opened.source], { type: 'text/markdown' }));
    await this.commit(p, noteId, opened.revision, await next.text());
  }

  async mkdir(path: string): Promise<void> {
    const p = normalize(path);
    await this.index();
    if (this.folders.has(p)) return;
    const outcome = await this.host.createFolder(p);
    this.invalidate();
    if (outcome.kind !== 'created' && outcome.kind !== 'exists') throw this.failure(outcome, p);
  }

  async move(from: string, to: string, opts?: { skip?: string[] }): Promise<void | StorageMoved> {
    const a = normalize(from);
    const b = normalize(to);
    // EMBED-020: an inserted file, renamed or moved by the host when it can.
    if (this.insertedFiles?.rename) {
      await this.index();
      if (this.isInserted(a)) return this.renameFile(a, b, opts);
    }
    // The host renames in place: a note or folder keeps its folder.
    if (dirname(a) !== dirname(b)) throw new FsError('Invalid', b, `The vault renames in place only: ${a} → ${b}`);
    const notes = await this.index();
    if (notes.has(b) || this.folders.has(b) || this.inserted.has(b)) throw new FsError('Exists', b);
    if (this.isInserted(a)) throw new FsError('ReadOnly', a, `The vault renames notes and folders only: ${a}`);
    const noteId = notes.get(a);
    let outcome: HostOutcome;
    if (noteId) {
      if (extname(a) !== extname(b)) throw new FsError('Invalid', b, `A note keeps its kind: ${a} → ${b}`);
      const name = basename(b).slice(0, basename(b).length - extname(b).length);
      const baseRevision = await this.base(a, noteId);
      outcome = await this.host.renameNote({ noteId, baseRevision, name });
      if (outcome.kind === 'renamed') {
        const now = normalize(outcome.path);
        const draft = this.edited.get(a);
        this.known.delete(a);
        this.edited.delete(a);
        if (outcome.revision !== undefined) this.known.set(now, outcome.revision);
        // The rename makes a new revision: the draft follows it only when it comes from the one renamed.
        if (draft !== undefined) this.edited.set(now, draft === baseRevision ? (outcome.revision ?? draft) : draft);
      }
    } else if (this.folders.has(a)) {
      outcome = await this.host.renameFolder(a, basename(b));
      // The notes keep their revisions under their new paths.
      if (outcome.kind === 'renamed')
        for (const map of [this.known, this.edited])
          for (const [key, revision] of [...map])
            if (key.startsWith(`${a}/`)) {
              map.delete(key);
              map.set(normalize(outcome.path) + key.slice(a.length), revision);
            }
    } else throw new FsError('NotFound', a);
    this.invalidate();
    if (outcome.kind !== 'renamed') throw this.failure(outcome, a);
    await this.relist();
  }

  /**
   * EMBED-020: an inserted file renamed or moved by the host, which rewrites
   * the links of the notes using it. Those notes have new revisions: their
   * next write is based on the host's, while a draft keeps the revision it
   * came from (its save is then a conflict, never an overwrite).
   */
  private async renameFile(from: string, to: string, opts?: { skip?: string[] }): Promise<StorageMoved> {
    if (this.listed.has(to) || this.folders.has(to) || this.inserted.has(to)) throw new FsError('Exists', to, t('host.renameExists', { name: basename(to) }));
    // A rejection of the host carries its message for the user.
    // EMBED-025: the notes the host leaves as they are, when told.
    const outcome = await (opts?.skip ? this.insertedFiles!.rename!(from, to, { skip: opts.skip }) : this.insertedFiles!.rename!(from, to));
    if (outcome.kind !== 'renamed') throw renameFailure(outcome.kind, from, to);
    const base = this.fileBases.get(from);
    this.fileBases.delete(from);
    if (base !== undefined) this.fileBases.set(outcome.path, base);
    for (const note of [...outcome.updated, ...outcome.failed]) this.known.delete(note);
    this.invalidate();
    await this.relist();
    return { path: outcome.path, updated: outcome.updated, failed: outcome.failed };
  }

  /** EMBED-016, EMBED-017: an inserted file deleted by the host, which asks the user. */
  private async removeFile(path: string): Promise<void> {
    const outcome = await this.insertedFiles!.delete(path);
    if (outcome.kind === 'cancelled') throw new FsError('Cancelled', path);
    this.invalidate();
    this.fileBases.delete(path);
    if (outcome.kind !== 'deleted') throw fileFailure(outcome, path);
    await this.relist();
  }

  async remove(path: string, opts?: { recursive?: boolean }): Promise<void> {
    const p = normalize(path);
    const notes = await this.index();
    const noteId = notes.get(p);
    if (!noteId && this.isInserted(p)) return this.removeFile(p);
    let outcome: HostOutcome;
    if (noteId) outcome = await this.host.deleteNote({ noteId, baseRevision: await this.base(p, noteId) });
    else if (this.folders.has(p)) {
      if (!opts?.recursive && [...notes.keys(), ...this.folders, ...this.inserted].some((x) => x.startsWith(`${p}/`))) throw new FsError('NotEmpty', p);
      outcome = await this.host.deleteFolder(p);
    } else throw new FsError('NotFound', p);
    this.invalidate();
    if (outcome.kind !== 'deleted') throw this.failure(outcome, p);
    await this.relist();
    for (const map of [this.known, this.edited]) for (const key of [...map.keys()]) if (key === p || key.startsWith(`${p}/`)) map.delete(key);
  }
}

/** A path of the host, normalised; none when it leaves the vault. */
function cleanPath(path: string): string[] {
  try {
    const p = normalize(path);
    return p ? [p] : [];
  } catch {
    return [];
  }
}

/** EMBED-016 to EMBED-018: the error for an answer of the host about an inserted file. */
function fileFailure(outcome: Exclude<StorageFileWritten, { kind: 'saved' }> | Exclude<StorageFileDeleted, { kind: 'deleted' }>, path: string): Error {
  switch (outcome.kind) {
    case 'conflict':
      return new FsError('Conflict', path, `${path} changed in the vault since it was read.`);
    case 'exists':
      return new FsError('Exists', path);
    case 'invalid':
      return new FsError('Invalid', path, `The vault keeps pictures, sounds, videos and PDF files only, not empty: ${path}`);
    case 'tooLarge':
      return new FsError('Invalid', path, `The vault keeps files of 64 MiB at most: ${path}`);
    case 'missing':
      return new FsError('NotFound', path);
    case 'refused':
      return new FsError('Permission', path, `The vault refused to change ${path}.`);
    default:
      return new HostFailure(path);
  }
}

/** EMBED-020: the error for an answer of the host to the renaming of an inserted file, with a message for the user. */
function renameFailure(kind: Exclude<StorageFileRenamed['kind'], 'renamed'>, from: string, to: string): Error {
  switch (kind) {
    case 'exists':
      return new FsError('Exists', to, t('host.renameExists', { name: basename(to) }));
    case 'invalid':
      return new FsError('Invalid', to, t('host.renameInvalid', { name: basename(to) }));
    case 'missing':
      return new FsError('NotFound', from, t('host.renameMissing', { name: basename(from) }));
    case 'refused':
      return new FsError('Permission', from, t('host.renameRefused', { name: basename(from) }));
    default:
      return new HostFailure(from, t('host.renameFailed', { name: basename(from) }));
  }
}

/** Paths of the host, normalised; those leaving the vault left out. */
const cleanPaths = (paths: unknown): string[] => (Array.isArray(paths) ? paths.flatMap((p) => (typeof p === 'string' ? cleanPath(p) : [])) : []);

/**
 * EMBED-016 to EMBED-018: the host's files when it gives all their calls, with
 * the paths of their answers normalised; `changed` once one was written or deleted.
 */
function hostFiles(files: StorageFiles | undefined, changed: () => void): StorageFiles | undefined {
  if (!files || typeof files !== 'object') return undefined;
  if (!(['list', 'read', 'uses', 'delete', 'write'] as const).every((m) => typeof files[m] === 'function')) return undefined;
  return {
    list: () => files.list(),
    read: (path) => files.read(path),
    uses: async (path) => (await files.uses(path))?.flatMap((u) => cleanPath(u.path).map((p) => ({ ...u, path: p }))) ?? null,
    delete: async (path) => {
      const outcome = await files.delete(path);
      if (outcome.kind === 'deleted') changed();
      return outcome.kind === 'deleted' ? { ...outcome, path: cleanPath(outcome.path ?? '')[0] ?? normalize(path) } : outcome;
    },
    write: async (path, bytes, baseSha256) => {
      const outcome = await (baseSha256 === undefined ? files.write(path, bytes) : files.write(path, bytes, baseSha256));
      if (outcome.kind !== 'saved') return outcome;
      changed();
      return { ...outcome, path: cleanPath(outcome.path ?? '')[0] ?? normalize(path) };
    },
    // EMBED-020: optional; older hosts do not rename their files.
    ...(typeof files.rename === 'function'
      ? {
          rename: async (from: string, to: string, opts?: { skip?: string[] }): Promise<StorageFileRenamed> => {
            const outcome = await (opts ? files.rename!(from, to, opts) : files.rename!(from, to));
            if (outcome.kind !== 'renamed') return outcome;
            changed();
            return { kind: 'renamed', path: cleanPath(outcome.path ?? '')[0] ?? normalize(to), updated: cleanPaths(outcome.updated), failed: cleanPaths(outcome.failed) };
          },
        }
      : {}),
  };
}

/** EMBED-012: the calls of the host's index that are calls, with the paths of their answers normalised. */
function hostIndex(index: StorageNoteIndex | undefined): StorageNoteIndex | undefined {
  if (!index || typeof index !== 'object') return undefined;
  const out: StorageNoteIndex = {};
  const paths = <T extends { path: string }>(list: T[] | null): T[] | null => list && list.map((x) => ({ ...x, path: normalize(x.path) }));
  if (typeof index.backlinks === 'function') out.backlinks = async (path) => paths(await index.backlinks!(path));
  if (typeof index.mentions === 'function') out.mentions = async (path) => paths(await index.mentions!(path));
  if (typeof index.search === 'function') out.search = async (query, opts) => paths(await index.search!(query, opts));
  if (typeof index.aliases === 'function') out.aliases = async () => paths(await index.aliases!());
  if (typeof index.graph === 'function')
    // EMBED-019: the option passed only when given; a path that cannot be cleaned (a file as written by an older host) is kept as written.
    out.graph = async (...opts) => {
      const graph = await index.graph!(...opts);
      return graph && { ...graph, nodes: graph.nodes.map((n) => ({ ...n, path: cleanPath(n.path)[0] ?? n.path })) };
    };
  return Object.keys(out).length ? out : undefined;
}
