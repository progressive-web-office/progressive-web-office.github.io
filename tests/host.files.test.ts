import { describe, expect, it } from 'vitest';
import { FsError, type StorageFiles } from '../src/fs/types';
import { listFiles } from '../src/fs/walk';
import { HostVaultProvider, type NotebookHost } from '../src/host/vault-provider';
import { sha256Hex } from '../src/folder/linked-files';

// EMBED-016, EMBED-017: the files inserted in the notes of the host's vault (pictures, sounds, videos, PDF).

/** A notebook host in memory with its inserted files: `files.delete` answers what `answer` says (the host's own dialog). */
function fakeHost(notes: Record<string, string>, inserted: Record<string, number[]>) {
  let seq = 0;
  const byId = new Map(Object.entries(notes).map(([path, source]) => [`n${++seq}`, { path, source, revision: `r${seq}` }]));
  const files = new Map<string, Uint8Array>(Object.entries(inserted).map(([path, bytes]) => [path, new Uint8Array(bytes)]));
  const calls: string[] = [];
  const state = { answer: 'deleted' as 'deleted' | 'cancelled' | 'missing' | 'refused' | 'failed' };
  const hostFiles: StorageFiles = {
    list: async () => [...files.keys()],
    read: async (path) => files.get(path) ?? null,
    uses: async (path) => (path === 'assets/photo.png' ? [{ path: './Home.md', contexts: ['![](assets/photo.png)'] }] : []),
    delete: async (path) => {
      calls.push(`delete ${path}`);
      if (state.answer !== 'deleted') return { kind: state.answer };
      files.delete(path);
      return { kind: 'deleted', path };
    },
    write: async (path, bytes, baseSha256) => {
      calls.push(`write ${path} ${baseSha256 ?? '-'}`);
      const current = files.get(path);
      if (baseSha256 !== undefined) {
        if (!current || (await sha256Hex(current)) !== baseSha256) return { kind: 'conflict' };
      } else if (current) return { kind: 'exists' };
      if (!bytes.length) return { kind: 'invalid' };
      files.set(path, bytes);
      return { kind: 'saved', path };
    },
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
    deleteNote: async ({ noteId }: { noteId: string }) => {
      calls.push(`deleteNote ${noteId}`);
      byId.delete(noteId);
      return { kind: 'deleted' };
    },
    files: hostFiles,
  } as unknown as NotebookHost;
  return { host, files, calls, state };
}

const bytesOf = async (b: Blob): Promise<number[]> => [...new Uint8Array(await b.arrayBuffer())];

describe('EMBED-017 the inserted files listed beside the notes', () => {
  it('lists them with the notes, their folders too, and reads them from the host', async () => {
    const { host } = fakeHost({ 'Home.md': '# Home' }, { 'assets/photo.png': [1, 2, 3], 'doc.pdf': [4] });
    const p = new HostVaultProvider(host, 'V');
    expect((await p.list('')).map((e) => `${e.kind}:${e.path}`)).toEqual(['directory:assets', 'file:doc.pdf', 'file:Home.md']);
    expect(await listFiles(p)).toEqual(['assets/photo.png', 'doc.pdf', 'Home.md']);
    expect(await bytesOf(await p.read('assets/photo.png'))).toEqual([1, 2, 3]);
    expect(await bytesOf(await p.openForEditing('doc.pdf'))).toEqual([4]);
    await expect(p.read('assets/other.png')).rejects.toMatchObject({ code: 'NotFound' });
    // The notes stay the host's notes, for the shell.
    expect(p.paths()).toEqual(['Home.md']);
  });

  it('gives the calls of the host only when all of them are there, the paths of their answers normalised', async () => {
    const { host } = fakeHost({ 'Home.md': '' }, { 'assets/photo.png': [1] });
    const p = new HostVaultProvider(host, 'V');
    expect(await p.insertedFiles!.uses('assets/photo.png')).toEqual([{ path: 'Home.md', contexts: ['![](assets/photo.png)'] }]);
    const partial = { ...host, files: { list: host.files!.list, read: host.files!.read } } as unknown as NotebookHost;
    expect(new HostVaultProvider(partial, 'V').insertedFiles).toBeUndefined();
    const { files: _f, ...without } = host;
    expect(new HostVaultProvider(without as NotebookHost, 'V').insertedFiles).toBeUndefined();
  });

  it('deletes a file through the host, which asks the user: no deletion of a note, and a refusal kept', async () => {
    const f = fakeHost({ 'Home.md': '' }, { 'photo.png': [1], 'other.png': [2] });
    const p = new HostVaultProvider(f.host, 'V');
    await p.list('');
    expect(p.asksBeforeRemoving('photo.png')).toBe(true);
    expect(p.asksBeforeRemoving('Home.md')).toBe(false);
    f.state.answer = 'cancelled';
    const cancelled = await p.remove('photo.png').catch((e: unknown) => e);
    expect(cancelled).toBeInstanceOf(FsError);
    expect((cancelled as FsError).code).toBe('Cancelled');
    f.state.answer = 'refused';
    await expect(p.remove('photo.png')).rejects.toMatchObject({ code: 'Permission' });
    f.state.answer = 'missing';
    await expect(p.remove('photo.png')).rejects.toMatchObject({ code: 'NotFound' });
    f.state.answer = 'deleted';
    await p.remove('photo.png');
    expect(f.calls).toEqual(['delete photo.png', 'delete photo.png', 'delete photo.png', 'delete photo.png']);
    expect(await listFiles(p)).toEqual(['Home.md', 'other.png']);
    // A folder holding a file is not empty.
    const g = fakeHost({}, { 'a/pic.png': [1] });
    const q = new HostVaultProvider(g.host, 'V');
    await expect(q.remove('a')).rejects.toMatchObject({ code: 'NotEmpty' });
  });

  it('saves a file opened for editing only over the bytes it was opened with', async () => {
    const f = fakeHost({}, { 'photo.png': [1, 2] });
    const p = new HostVaultProvider(f.host, 'V');
    await p.openForEditing('photo.png');
    await p.saveEdited('photo.png', new Blob([new Uint8Array([3])]));
    expect([...f.files.get('photo.png')!]).toEqual([3]);
    expect(f.calls).toEqual([`write photo.png ${await sha256Hex(new Uint8Array([1, 2]))}`]);
    // Changed elsewhere since: a conflict, the host's file kept.
    await p.openForEditing('photo.png');
    f.files.set('photo.png', new Uint8Array([9]));
    await expect(p.saveEdited('photo.png', new Blob([new Uint8Array([4])]))).rejects.toMatchObject({ code: 'Conflict' });
    expect([...f.files.get('photo.png')!]).toEqual([9]);
  });

  it('creates a new file through the host, never over another; without files the vault keeps notes only', async () => {
    const f = fakeHost({}, { 'photo.png': [1] });
    const p = new HostVaultProvider(f.host, 'V');
    await p.write('new.png', new Blob([new Uint8Array([5])]));
    expect(f.calls).toEqual(['write new.png -']);
    expect(await listFiles(p)).toEqual(['new.png', 'photo.png']);
    await expect(p.write('new.png', new Blob([]))).rejects.toBeInstanceOf(FsError);
    // Written or deleted through its calls, the vault is listed again.
    await p.insertedFiles!.write('copy.png', new Uint8Array([6]));
    expect(await listFiles(p)).toEqual(['copy.png', 'new.png', 'photo.png']);
    await p.insertedFiles!.delete('copy.png');
    expect(await listFiles(p)).toEqual(['new.png', 'photo.png']);
    const { files: _f, ...without } = f.host;
    await expect(new HostVaultProvider(without as NotebookHost, 'V').write('x.png', new Blob(['x']))).rejects.toMatchObject({ code: 'ReadOnly' });
  });
});
