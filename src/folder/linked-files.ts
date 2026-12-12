/**
 * EMBED-016, EMBED-018: the file of the folder a picture of a note links to —
 * deleted through the storage that asks the user (a host application's
 * vault), or given the picture as edited: the file replaced, or a copy made
 * next to the note. EMBED-023: a new picture of a note, a file next to it.
 * EMBED-025: the file renamed or moved by the storage, the links of the
 * other notes following.
 */
import { extensionForType, mediaTypeForName } from '../document/model';
import { basename, dirname, extname, findPath, FsError, join, normalize, relative, sha256Hex, type StorageProvider } from '../fs';
import { t } from '../i18n';
import type { NoteVault } from './vault';

export { sha256Hex };

/** The user's choice for an edited picture linked to a file: replace the file, or save a copy next to the note. */
export type EditedPictureChoice = 'replace' | 'copy';

/** `photo.png` → `photo (2).png`, the first number free among `taken` (lower-case names). */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf('.');
  let [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let n = 2;
  const numbered = / \((\d+)\)$/.exec(stem);
  if (numbered) {
    stem = stem.slice(0, numbered.index);
    n = Number(numbered[1]) + 1;
  }
  while (taken.has(`${stem} (${n})${ext}`.toLowerCase())) n++;
  return `${stem} (${n})${ext}`;
}

export interface EditedPicture {
  provider: StorageProvider;
  vault: NoteVault;
  /** The files of the folder. */
  files: readonly string[];
  /** The note, from the root of the folder. */
  note: string;
  /** The picture's link, as written in the note. */
  src: string;
  edited: { bytes: Uint8Array; mediaType: string };
  /** The bytes the picture had when read. */
  original: Uint8Array;
  /** Ask the user, naming the file and telling how many notes use it (undefined when unknown); null when cancelled. */
  choose(name: string, uses: number | undefined): Promise<EditedPictureChoice | null>;
}

/**
 * EMBED-018: the edited picture written as the user chooses. The link the
 * note now writes (the same when the file was replaced, the copy's
 * otherwise); null when cancelled; undefined when the link names no file of
 * the folder. Rejects with a message to show when the file could not be
 * written.
 */
export async function saveEditedPicture(o: EditedPicture): Promise<string | null | undefined> {
  const path = findPath(o.src, o.note, o.files);
  if (!path) return undefined;
  const uses = await o.vault.notesUsing(path, o.files).catch(() => undefined);
  const choice = await o.choose(basename(path), uses?.length);
  if (!choice) return null;
  const host = o.provider.insertedFiles;
  if (choice === 'replace') {
    if (host) {
      const outcome = await host.write(path, o.edited.bytes, await sha256Hex(o.original));
      if (outcome.kind !== 'saved') throw new Error(writeFailure(outcome.kind, basename(path)));
      return normalize(outcome.path) === path ? o.src : relative(o.note, outcome.path);
    }
    await o.provider.write(path, new Blob([o.edited.bytes as BlobPart]));
    return o.src;
  }
  // A copy next to the note, named after the file, with the extension of its type.
  const dir = dirname(o.note);
  const name = mediaTypeForName(path) === o.edited.mediaType ? basename(path) : `${basename(path).slice(0, basename(path).length - extname(path).length) || 'picture'}.${extensionForType(o.edited.mediaType)}`;
  const taken = new Set((await o.provider.list(dir).catch(() => [])).map((e) => e.name.toLowerCase()));
  for (let tries = 0; tries < 100; tries++) {
    const target = join(dir, copyName(name, taken));
    if (host) {
      const outcome = await host.write(target, o.edited.bytes);
      if (outcome.kind === 'exists') {
        taken.add(basename(target).toLowerCase());
        continue;
      }
      if (outcome.kind !== 'saved') throw new Error(writeFailure(outcome.kind, basename(target)));
      return relative(o.note, normalize(outcome.path));
    }
    await o.provider.write(target, new Blob([o.edited.bytes as BlobPart]));
    return relative(o.note, target);
  }
  throw new Error(writeFailure('exists', name));
}

/**
 * EMBED-023: a new picture of a note (a drawing, a painting) written as a file
 * next to it, under `name` when it is free, else numbered ("drawing (2).svg"),
 * with the extension of its type. Through the host application, a new file
 * (no base): the host may store it elsewhere, and the link follows the path
 * it answers. The link the note writes, relative to it. Rejects with a
 * message to show when the file could not be written.
 */
export async function storeNewPicture(o: { provider: StorageProvider; note: string; bytes: Uint8Array; mediaType: string; name: string }): Promise<string> {
  const ext = extensionForType(o.mediaType);
  const stem = o.name.slice(0, o.name.length - extname(o.name).length) || 'picture';
  const name = mediaTypeForName(o.name) === o.mediaType ? o.name : `${stem}.${ext}`;
  const dir = dirname(o.note);
  const host = o.provider.insertedFiles;
  const taken = new Set((await o.provider.list(dir).catch(() => [])).map((e) => e.name.toLowerCase()));
  const free = (): string => (taken.has(name.toLowerCase()) ? copyName(name, taken) : name);
  for (let tries = 0; tries < 100; tries++) {
    const target = join(dir, free());
    if (host) {
      const outcome = await host.write(target, o.bytes);
      if (outcome.kind === 'exists') {
        taken.add(basename(target).toLowerCase());
        continue;
      }
      if (outcome.kind !== 'saved') throw new Error(writeFailure(outcome.kind, basename(target)));
      return relative(o.note, normalize(outcome.path));
    }
    await o.provider.write(target, new Blob([o.bytes as BlobPart]));
    return relative(o.note, target);
  }
  throw new Error(writeFailure('exists', name));
}

/** EMBED-025: a file renamed or moved from a picture of a note: where it was and is, its new link from the note, and the notes whose links followed or could not. */
export interface RenamedLinkedFile {
  from: string;
  path: string;
  link: string;
  updated: string[];
  failed: string[];
}

/**
 * EMBED-025: the file a picture of the note links to (`src`, as written)
 * renamed or moved by the storage to `to` (a link from the note, unencoded);
 * the storage rewrites the links of the other notes, not those of the note,
 * which the editor follows itself. Null when it is the same file. Rejects
 * with a message to show.
 */
export async function renameLinkedFile(o: { provider: StorageProvider; files: readonly string[]; note: string; src: string; to: string }): Promise<RenamedLinkedFile | null> {
  const from = findPath(o.src, o.note, o.files);
  if (!from) throw new Error(t('folder.missing', { path: o.src }));
  let target: string;
  try {
    target = normalize(join(dirname(o.note), o.to));
  } catch {
    throw new FsError('Invalid', o.to, t('host.renameInvalid', { name: o.to.split('/').pop() ?? o.to }));
  }
  if (!target || target === from) return null;
  const moved = await o.provider.move(from, target, { skip: [o.note] });
  const path = moved ? moved.path : target;
  return { from, path, link: relative(o.note, path), updated: moved ? moved.updated.filter((n) => n !== o.note) : [], failed: moved ? moved.failed : [] };
}

/** The message for a file the vault did not write. */
function writeFailure(kind: string, name: string): string {
  switch (kind) {
    case 'conflict':
      return t('linked.conflict', { name });
    case 'invalid':
      return t('linked.invalid', { name });
    case 'tooLarge':
      return t('linked.tooLarge', { name });
    case 'refused':
      return t('linked.refused', { name });
    default:
      return t('linked.failed', { name });
  }
}

/**
 * EMBED-016: delete the file a picture of the note links to, through the
 * storage, which asks the user itself (nothing is asked here). Rejects with a
 * message to show when the file is not there or was not deleted.
 */
export async function deleteLinkedFile(provider: StorageProvider, files: readonly string[], note: string, src: string): Promise<'deleted' | 'cancelled'> {
  const path = findPath(src, note, files);
  if (!path) throw new Error(t('folder.missing', { path: src }));
  const name = basename(path);
  if (!provider.asksBeforeRemoving?.(path)) throw new Error(t('linked.deleteFailed', { name }));
  try {
    await provider.remove(path);
    return 'deleted';
  } catch (err) {
    const code = err instanceof FsError ? err.code : undefined;
    if (code === 'Cancelled') return 'cancelled';
    if (code === 'NotFound') throw new Error(t('folder.missing', { path: name }));
    if (code === 'Permission' || code === 'ReadOnly') throw new Error(t('linked.deleteRefused', { name }));
    throw new Error(t('linked.deleteFailed', { name }));
  }
}
