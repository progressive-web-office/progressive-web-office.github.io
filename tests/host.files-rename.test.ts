import { describe, expect, it } from 'vitest';
import { Explorer, FsError, listFiles, MemoryProvider, type ExplorerChange, type StorageFileRenamed, type StorageFiles } from '../src/fs';
import { HostVaultProvider, type NotebookHost } from '../src/host/vault-provider';
import { renameLinkedFile } from '../src/folder/linked-files';

// EMBED-020: the inserted files of the host's vault renamed and moved by the host, the links of the notes following.

/** A notebook host in memory with inserted files; `files.rename` answers `answer` when set, else renames and rewrites the links. */
function fakeHost(notes: Record<string, string>, inserted: Record<string, number[]>, opts: { rename?: boolean } = {}) {
  let seq = 0;
  const byId = new Map(Object.entries(notes).map(([path, source]) => [`n${++seq}`, { path, source, revision: `r${seq}` }]));
  const files = new Map<string, Uint8Array>(Object.entries(inserted).map(([path, bytes]) => [path, new Uint8Array(bytes)]));
  const calls: string[] = [];
  /** EMBED-025: the notes the host was told not to rewrite, at each rename. */
  const skips: (string[] | undefined)[] = [];
  const state: { answer?: Exclude<StorageFileRenamed['kind'], 'renamed'>; reject?: string; failed: string[] } = { failed: [] };
  const hostFiles: StorageFiles = {
    list: async () => [...files.keys()],
    read: async (path) => (path.endsWith('.docx') ? null : (files.get(path) ?? null)),
    uses: async () => [],
    delete: async () => ({ kind: 'refused' }),
    write: async () => ({ kind: 'refused' }),
    ...(opts.rename === false
      ? {}
      : {
          rename: async (from: string, to: string, opts?: { skip?: string[] }): Promise<StorageFileRenamed> => {
            calls.push(`rename ${from} ${to}`);
            skips.push(opts?.skip);
            if (state.reject) throw new Error(state.reject);
            if (state.answer) return { kind: state.answer };
            const bytes = files.get(from);
            if (!bytes) return { kind: 'missing' };
            files.delete(from);
            files.set(to, bytes);
            const updated: string[] = [];
            for (const n of byId.values())
              if (n.source.includes(from) && !opts?.skip?.includes(n.path)) {
                n.source = n.source.split(from).join(to);
                n.revision = `r${++seq}`;
                updated.push(`./${n.path}`);
              }
            return { kind: 'renamed', path: `./${to}`, updated, failed: state.failed };
          },
        }),
  };
  const host = {
    list: async () => [...byId].map(([noteId, n]) => ({ noteId, path: n.path })),
    listFolders: async () => [],
    read: async (noteId: string) => {
      const n = byId.get(noteId);
      return n ? { kind: 'opened', noteId, ...n } : { kind: 'refused' };
    },
    statNote: async (noteId: string) => ({ kind: 'stat', noteId, path: byId.get(noteId)!.path, revision: byId.get(noteId)!.revision }),
    write: async () => ({ kind: 'refused' }),
    createAt: async () => ({ kind: 'refused' }),
    createFolder: async () => ({ kind: 'refused' }),
    renameFolder: async () => ({ kind: 'refused' }),
    deleteFolder: async () => ({ kind: 'refused' }),
    renameNote: async () => ({ kind: 'refused' }),
    deleteNote: async () => ({ kind: 'refused' }),
    files: hostFiles,
  } as unknown as NotebookHost;
  return { host, files, calls, skips, state, source: (path: string) => [...byId.values()].find((n) => n.path === path)?.source };
}

describe('EMBED-020 an inserted file renamed and moved through the host', () => {
  it('renames in place and moves to another folder by the host, the stored path and the notes it changed normalised', async () => {
    const f = fakeHost({ 'Home.md': '![](photo.png)', 'Other.md': 'none' }, { 'photo.png': [1], 'pics/keep.png': [2] });
    const p = new HostVaultProvider(f.host, 'V');
    expect(typeof p.insertedFiles!.rename).toBe('function');
    await p.list('');
    expect(await p.move('photo.png', 'holiday.png')).toEqual({ path: 'holiday.png', updated: ['Home.md'], failed: [] });
    expect(f.source('Home.md')).toBe('![](holiday.png)');
    expect(await listFiles(p)).toEqual(['pics/keep.png', 'holiday.png', 'Home.md', 'Other.md']);
    // To another folder: a full path of the vault.
    expect(await p.move('holiday.png', 'pics/holiday.png')).toEqual({ path: 'pics/holiday.png', updated: ['Home.md'], failed: [] });
    expect(f.calls).toEqual(['rename photo.png holiday.png', 'rename holiday.png pics/holiday.png']);
    expect(await listFiles(p)).toEqual(['pics/holiday.png', 'pics/keep.png', 'Home.md', 'Other.md']);
    // The notes the host rewrote are read again from it, at their new revision.
    expect(await (await p.read('Home.md')).text()).toBe('![](pics/holiday.png)');
  });

  it('gives the notes whose links the host could not rewrite', async () => {
    const f = fakeHost({ 'Home.md': '![](photo.png)' }, { 'photo.png': [1] });
    f.state.failed = ['./Locked.md'];
    const p = new HostVaultProvider(f.host, 'V');
    expect(await p.move('photo.png', 'other.png')).toEqual({ path: 'other.png', updated: ['Home.md'], failed: ['Locked.md'] });
  });

  it('says clearly why the host did not rename, and passes on its own message', async () => {
    const f = fakeHost({}, { 'photo.png': [1], 'taken.png': [2] });
    const p = new HostVaultProvider(f.host, 'V');
    // A name taken in the vault: not even asked.
    await expect(p.move('photo.png', 'taken.png')).rejects.toMatchObject({ code: 'Exists', message: '“taken.png” already exists in the vault.' });
    expect(f.calls).toEqual([]);
    const cases: [Exclude<StorageFileRenamed['kind'], 'renamed'>, string, RegExp][] = [
      ['exists', 'Exists', /already exists in the vault/],
      ['invalid', 'Invalid', /“new\.png” is not a valid name or place/],
      ['missing', 'NotFound', /no longer in the vault/],
      ['refused', 'Permission', /refused to rename or move “photo\.png”/],
      ['failed', 'Failed', /could not be renamed or moved/],
    ];
    for (const [answer, code, message] of cases) {
      f.state.answer = answer;
      const err = (await p.move('photo.png', 'new.png').catch((e: unknown) => e)) as Error & { code?: string };
      expect(err.message).toMatch(message);
      if (code !== 'Failed') expect(err).toMatchObject({ code });
    }
    f.state.answer = undefined;
    f.state.reject = 'The disk is full.';
    await expect(p.move('photo.png', 'new.png')).rejects.toThrow('The disk is full.');
    expect(await listFiles(p)).toEqual(['photo.png', 'taken.png']);
  });

  it('keeps refusing to rename an inserted file when the host cannot, and a note keeps its folder', async () => {
    const f = fakeHost({ 'Home.md': '' }, { 'photo.png': [1] }, { rename: false });
    const p = new HostVaultProvider(f.host, 'V');
    expect(p.insertedFiles).toBeDefined();
    expect(p.insertedFiles!.rename).toBeUndefined();
    await expect(p.move('photo.png', 'other.png')).rejects.toMatchObject({ code: 'ReadOnly' });
    await expect(p.move('photo.png', 'pics/photo.png')).rejects.toBeInstanceOf(FsError);
    const g = fakeHost({ 'Home.md': '' }, { 'photo.png': [1] });
    await expect(new HostVaultProvider(g.host, 'V').move('Home.md', 'pics/Home.md')).rejects.toMatchObject({ code: 'Invalid' });
    expect(g.calls).toEqual([]);
  });
});

describe('EMBED-020 a file of the vault the host does not give to read', () => {
  it('is listed, and reading it says it cannot be read from the vault rather than that it is missing', async () => {
    const f = fakeHost({}, { 'report.docx': [1, 2] });
    const p = new HostVaultProvider(f.host, 'V');
    expect(await listFiles(p)).toEqual(['report.docx']);
    await expect(p.openForEditing('report.docx')).rejects.toMatchObject({ code: 'Unreadable' });
    await expect(p.read('report.docx')).rejects.toMatchObject({ code: 'Unreadable' });
    await expect(p.read('gone.docx')).rejects.toMatchObject({ code: 'NotFound' });
  });
});

describe('EMBED-020 the explorer, with a storage that rewrites the links of a moved file', () => {
  /** A folder in memory whose `move` of a picture answers what the storage did besides. */
  async function explorer(prompted: string) {
    const provider = new MemoryProvider('memory', 'Memory', { 'Home.md': '![](photo.png)', 'photo.png': 'P', 'pics/keep.png': 'K' });
    const plain = provider.move.bind(provider);
    const moves: string[] = [];
    Object.assign(provider, {
      move: async (from: string, to: string) => {
        moves.push(`${from} → ${to}`);
        // The storage may keep it under another path than asked: the one it answers is used.
        const stored = to === 'pics/photo.png' ? 'pics/photo 2.png' : to;
        await plain(from, stored);
        return from.endsWith('.png') ? { path: stored, updated: ['Home.md'], failed: ['Locked.md'] } : undefined;
      },
    });
    const changes: ExplorerChange[] = [];
    const x = new Explorer({ provider, onOpen: () => undefined, confirm: async () => true, prompt: async () => prompted, onChange: (c) => void changes.push(c) });
    document.body.replaceChildren(x.element);
    await x.refresh();
    const row = (path: string): HTMLButtonElement => x.element.querySelector<HTMLButtonElement>(`[data-path="${path}"]`)!;
    return { provider, x, row, moves, changes };
  }

  it('renames keeping the extension, and tells which notes followed', async () => {
    const { provider, x, row, moves, changes } = await explorer('holiday');
    row('photo.png').click();
    await x.renameSelected();
    expect(moves).toEqual(['photo.png → holiday.png']);
    expect(await listFiles(provider)).toEqual(['pics/keep.png', 'holiday.png', 'Home.md']);
    expect(changes).toEqual([{ type: 'rename', path: 'photo.png', to: 'holiday.png', kind: 'file', updated: ['Home.md'], failed: ['Locked.md'] }]);
  });

  it('moves into a folder, and tells which notes followed; a note moved tells nothing more', async () => {
    const { x, row, changes } = await explorer('unused');
    row('photo.png').click();
    await x.moveSelectionInto('pics');
    expect(changes).toEqual([{ type: 'move', path: 'photo.png', to: 'pics/photo 2.png', kind: 'file', updated: ['Home.md'], failed: ['Locked.md'] }]);
    expect(x.element.querySelector('[data-path="pics/photo 2.png"]')).not.toBeNull();
    row('Home.md').click();
    await x.moveSelectionInto('pics');
    expect(changes[1]).toEqual({ type: 'move', path: 'Home.md', to: 'pics/Home.md', kind: 'file' });
  });
});

describe('EMBED-025 the file of a picture of the open note renamed or moved through the host', () => {
  it('passes the open note as one not to rewrite, and the open note alone is left to the editor', async () => {
    const f = fakeHost({ 'notes/Home.md': '![](../img/my photo.png)', 'Other.md': '![](img/my photo.png)' }, { 'img/my photo.png': [1] });
    const p = new HostVaultProvider(f.host, 'V');
    expect(await p.move('img/my photo.png', 'img/holiday.png', { skip: ['notes/Home.md'] })).toEqual({ path: 'img/holiday.png', updated: ['Other.md'], failed: [] });
    expect(f.skips).toEqual([['notes/Home.md']]);
    expect(f.source('notes/Home.md')).toBe('![](../img/my photo.png)');
    expect(f.source('Other.md')).toBe('![](img/holiday.png)');
    // Without the option, as before: no third argument.
    await p.move('img/holiday.png', 'img/again.png');
    expect(f.skips).toEqual([['notes/Home.md'], undefined]);
  });

  it('resolves the link as written from the note, and answers the new link from the note', async () => {
    const f = fakeHost({ 'notes/Home.md': '![](../img/my%20photo.png)', 'Other.md': '![](img/my photo.png)' }, { 'img/my photo.png': [1], 'img/keep.png': [2] });
    const p = new HostVaultProvider(f.host, 'V');
    const files = await listFiles(p);
    // An encoded link, renamed and moved; the new link unencoded, relative to the note.
    expect(await renameLinkedFile({ provider: p, files, note: 'notes/Home.md', src: '../img/my%20photo.png', to: '../pics/holiday.png' })).toEqual({
      from: 'img/my photo.png',
      path: 'pics/holiday.png',
      link: '../pics/holiday.png',
      updated: ['Other.md'],
      failed: [],
    });
    expect(f.calls).toEqual(['rename img/my photo.png pics/holiday.png']);
    expect(f.skips).toEqual([['notes/Home.md']]);
    // An embed by name: found where it is; the new link is typed from the note.
    expect(await renameLinkedFile({ provider: p, files: await listFiles(p), note: 'notes/Home.md', src: 'keep.png', to: 'kept.png' })).toMatchObject({ from: 'img/keep.png', path: 'notes/kept.png', link: 'kept.png' });
  });

  it('answers null for the same file, and says why it cannot rename', async () => {
    const f = fakeHost({ 'Home.md': '' }, { 'photo.png': [1], 'taken.png': [2] });
    const p = new HostVaultProvider(f.host, 'V');
    const files = await listFiles(p);
    expect(await renameLinkedFile({ provider: p, files, note: 'Home.md', src: 'photo.png', to: './photo.png' })).toBeNull();
    await expect(renameLinkedFile({ provider: p, files, note: 'Home.md', src: 'gone.png', to: 'x.png' })).rejects.toThrow('gone.png');
    await expect(renameLinkedFile({ provider: p, files, note: 'Home.md', src: 'photo.png', to: 'taken.png' })).rejects.toThrow('“taken.png” already exists in the vault.');
    await expect(renameLinkedFile({ provider: p, files, note: 'Home.md', src: 'photo.png', to: '../out.png' })).rejects.toThrow('“out.png” is not a valid name or place for this file in the vault.');
    f.state.answer = 'refused';
    await expect(renameLinkedFile({ provider: p, files, note: 'Home.md', src: 'photo.png', to: 'new.png' })).rejects.toThrow(/refused to rename or move “photo\.png”/);
    expect(f.calls).toEqual(['rename photo.png new.png']);
  });
});
