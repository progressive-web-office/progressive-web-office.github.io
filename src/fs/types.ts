/**
 * Storage-independent file system interface (FOLDER-004). This module depends
 * on nothing outside `src/fs/`, so that it can become a library shared by other
 * web apps (e.g. QRShare).
 */

export interface Entry {
  name: string;
  /** `/`-separated path from the provider root, without a leading `/` (`''` is the root). */
  path: string;
  kind: 'file' | 'directory';
  size?: number;
  lastModified?: number;
  /** EMBED-011: an opaque version given by the storage, changed when the content changed (compared for equality only). */
  stamp?: string;
}

export interface ProviderCapabilities {
  /** Files can be written, moved and removed. */
  write: boolean;
  /** A host that permits writes but cannot delete files sets this to false. */
  remove?: boolean;
  /** Access survives a reload (a remembered handle, the browser's private storage, a server). */
  persistentAccess: boolean;
}

/**
 * EMBED-012: an index of the notes kept by the storage itself (a host
 * application). Each call is optional; null means it has nothing (no vault
 * open), and the application's own index is used instead.
 */
export interface StorageNoteIndex {
  notes?(): Promise<string[] | null>;
  propertyValues?(name: string): Promise<{ value: string; notes: string[] }[] | null>;
  /** The notes linking to `path`, with the words around each link. */
  backlinks?(path: string): Promise<{ path: string; contexts: string[] }[] | null>;
  /** The notes naming `path` without a link. */
  mentions?(path: string): Promise<{ path: string; contexts: string[] }[] | null>;
  /** The notes holding `query`, the best first. */
  search?(query: string, opts?: { case?: boolean }): Promise<{ path: string; snippets: string[] }[] | null>;
  /**
   * The notes and files and the links between them (`edges` hold indexes of
   * `nodes`). EMBED-019: with `attachments`, the files the notes insert or
   * link to are nodes too (`kind: 'attachment'`, their vault path); asked so
   * only when the user shows them.
   */
  graph?(opts?: { attachments?: boolean }): Promise<{ nodes: { path: string; kind: string; tags?: string[] }[]; edges: [number, number][]; skipped?: number } | null>;
  aliases?(): Promise<{ alias: string; path: string }[] | null>;
}

export interface StorageModelFile {
  name: string;
  size: number;
  sha256: string;
}

/**
 * EMBED-014: the models the storage's host application gets for the meaning
 * of the notes: it asks the user, downloads and checks them.
 */
export interface StorageModels {
  /** The files of the model, once the user agreed and they are there; null when refused or not available. */
  ensure(modelId: string): Promise<StorageModelFile[] | null>;
  /** The bytes `start` to `end` (excluded) of the file with this SHA-256. */
  read(sha256: string, start: number, end: number): Promise<Uint8Array>;
}

/** EMBED-016: the answer of the host to the deletion of an inserted file; it asked the user first. */
export type StorageFileDeleted = { kind: 'deleted'; path: string } | { kind: 'cancelled' | 'missing' | 'refused' | 'failed' };

/** EMBED-018: the answer of the host to the writing of an inserted file; `path` is the one stored. */
export type StorageFileWritten = { kind: 'saved'; path: string } | { kind: 'conflict' | 'exists' | 'invalid' | 'tooLarge' | 'refused' | 'failed' };

/**
 * EMBED-020: the answer of the host to the renaming or moving of an inserted
 * file: `path` is the one stored; `updated` and `failed` are the notes whose
 * links it rewrote, or could not.
 */
export type StorageFileRenamed = { kind: 'renamed'; path: string; updated: string[]; failed: string[] } | { kind: 'missing' | 'exists' | 'invalid' | 'refused' | 'failed' };

/** EMBED-020: what a move changed besides the entry: the path it is stored at, and the notes whose links followed it, or could not. */
export interface StorageMoved {
  path: string;
  updated: string[];
  failed: string[];
}

/**
 * EMBED-016 to EMBED-018: the files inserted in the notes (pictures, sounds,
 * videos, PDF), kept by the storage's host application. Paths are from the
 * root of the vault. Any call may reject. EMBED-020: `list` gives every file
 * that is not a note, `read` the bytes of pictures, sounds, videos and PDF
 * only.
 */
export interface StorageFiles {
  /** The paths of the inserted files. */
  list(): Promise<string[]>;
  /** The bytes of a file; null when it is not there. */
  read(path: string): Promise<Uint8Array | null>;
  /** The notes whose pictures, embeds or links resolve to this file; null when the host cannot tell. */
  uses(path: string): Promise<{ path: string; contexts: string[] }[] | null>;
  /**
   * Delete a file: the host asks the user in its own dialog (naming the notes
   * using it, saying whether it goes to the trash), so nothing is asked before.
   */
  delete(path: string): Promise<StorageFileDeleted>;
  /**
   * Write a file. With `baseSha256` (hexadecimal), the file is replaced only if
   * its bytes still have that SHA-256 (else `conflict`); without, a new file is
   * made (`exists` when the path is taken).
   */
  write(path: string, bytes: Uint8Array, baseSha256?: string): Promise<StorageFileWritten>;
  /**
   * EMBED-020: rename or move a file, `to` being a full path of the vault; the
   * links of the notes using it follow. Optional: without it, inserted files
   * are not renamed. EMBED-025: `skip`, the notes whose links the host leaves
   * as they are (the note open in the editor, which follows them itself); best
   * effort: a host that ignores it rewrites them too.
   */
  rename?(from: string, to: string, opts?: { skip?: string[] }): Promise<StorageFileRenamed>;
}

export interface StorageProvider {
  /** EMBED-016 to EMBED-018: the files inserted in the notes, kept by its host application, if any. */
  insertedFiles?: StorageFiles;
  /**
   * EMBED-017: the storage asks the user itself before removing this path (a
   * host application's own dialog): nothing is asked before `remove`, which
   * rejects with `Cancelled` when the user says no.
   */
  asksBeforeRemoving?(path: string): boolean;
  /** EMBED-014: the models its host application gets, if any. */
  models?: StorageModels;
  /** EMBED-012: the storage's own index of the notes, if it keeps one. */
  noteIndex?: StorageNoteIndex;
  /** Stable identifier, e.g. `fsa:thesis`, `opfs`, `webdav:https://…`. */
  id: string;
  /** Name shown to the user. */
  label: string;
  capabilities: ProviderCapabilities;
  /** Entries of a directory (not recursive), directories first then by name. */
  list(path: string): Promise<Entry[]>;
  read(path: string): Promise<Blob>;
  /** Write a file, creating it and its parent directories when needed. */
  write(path: string, data: Blob): Promise<void>;
  /** Update an existing file while holding a writer lock. Reject on a competing write. */
  updateExisting?(path: string, transform: (current: Blob) => Promise<Blob>): Promise<void>;
  /**
   * Read a file to edit it, and save what was edited (EMBED-005): the save is
   * refused (`Conflict`) when the file changed since it was opened, whatever
   * was read of it meanwhile. Without them, `read` and `write` are used.
   */
  openForEditing?(path: string): Promise<Blob>;
  saveEdited?(path: string, data: Blob): Promise<void>;
  mkdir(path: string): Promise<void>;
  /**
   * Rename or move a file or directory; the target must not exist. EMBED-020:
   * a storage that rewrites the links of the notes itself (a host's inserted
   * file) answers where it stored the entry and which notes followed;
   * EMBED-025: but not those of `skip`, when it can.
   */
  move(from: string, to: string, opts?: { skip?: string[] }): Promise<void | StorageMoved>;
  remove(path: string, opts?: { recursive?: boolean }): Promise<void>;
}

/**
 * `Cancelled`: the user said no to the storage's own question (EMBED-017).
 * `Unreadable`: the storage keeps the file but does not give its bytes (a
 * host's vault gives pictures, sounds, videos and PDF only, EMBED-020).
 */
export type FsErrorCode = 'NotFound' | 'Exists' | 'ReadOnly' | 'Permission' | 'Conflict' | 'NotEmpty' | 'Invalid' | 'Cancelled' | 'Unreadable';

export class FsError extends Error {
  constructor(
    readonly code: FsErrorCode,
    readonly path: string,
    message = `${code}: ${path}`,
  ) {
    super(message);
    this.name = 'FsError';
  }
}
