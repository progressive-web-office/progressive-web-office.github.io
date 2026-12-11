import { describe, expect, it } from 'vitest';
import { MemoryProvider, type StorageNoteIndex } from '../src/fs';
import { NoteVault } from '../src/folder/vault';
import { HostVaultProvider, type NotebookHost } from '../src/host/vault-provider';

// EMBED-012: the index of the notes kept by the host application, used instead of reading the notes.

/** A folder whose notes are counted when read, with an index of the host. */
function folder(files: Record<string, string>, index?: StorageNoteIndex) {
  const provider = new MemoryProvider('m', 'M', files);
  const read: string[] = [];
  const plain = provider.read.bind(provider);
  provider.read = async (path) => {
    read.push(path);
    return plain(path);
  };
  if (index) Object.assign(provider, { noteIndex: index });
  return { vault: new NoteVault(provider), read };
}

describe('EMBED-012 the index of the host', () => {
  it('gives the backlinks, with the words around each link, without reading the notes', async () => {
    const { vault, read } = folder({ 'A.md': 'no link here', 'B.md': 'nor here' }, {
      backlinks: async (path) => (path === 'A.md' ? [{ path: 'B.md', contexts: ['See [[A]].', 'Again [[A]].'] }, { path: 'C.md', contexts: [] }] : []),
    });
    expect(await vault.backlinks('A.md')).toEqual([
      { from: 'B.md', context: 'See [[A]].' },
      { from: 'B.md', context: 'Again [[A]].' },
      { from: 'C.md', context: '' },
    ]);
    expect(read).toEqual([]);
  });

  it('gives the links and the links to notes not written yet from its graph', async () => {
    const { vault, read } = folder({}, {
      graph: async () => ({
        nodes: [{ path: 'A.md', kind: 'note' }, { path: 'B.md', kind: 'note' }, { path: 'Later', kind: 'missing' }, { path: 'pic.png', kind: 'attachment' }, { path: 'x', kind: 'future' }],
        edges: [[0, 1], [1, 0], [0, 2], [1, 2], [0, 3], [0, 4], [0, 1]],
      }),
    });
    expect(await vault.links()).toEqual([{ from: 'A.md', to: 'B.md' }, { from: 'B.md', to: 'A.md' }]);
    expect(await vault.unresolved()).toEqual(new Map([['Later', [{ from: 'A.md' }, { from: 'B.md' }]]]));
    expect(read).toEqual([]);
  });

  it('resolves a link by an alias of the host, without reading the notes', async () => {
    const { vault, read } = folder({ 'Notes/Alpha.md': 'a', 'Beta.md': 'b' }, {
      aliases: async () => [{ alias: 'First', path: 'Notes/Alpha.md' }],
    });
    vault.listed([{ name: 'Alpha.md', path: 'Notes/Alpha.md', kind: 'file' }, { name: 'Beta.md', path: 'Beta.md', kind: 'file' }]);
    expect(await vault.resolve('first', 'Beta.md')).toBe('Notes/Alpha.md');
    expect(await vault.resolve('Alpha', 'Beta.md')).toBe('Notes/Alpha.md');
    expect(await vault.resolve('Gamma', 'Beta.md')).toBeUndefined();
    expect(read).toEqual([]);
  });

  it('gives the mentions without a link', async () => {
    const { vault } = folder({}, { mentions: async () => [{ path: 'B.md', contexts: ['Alpha is near.'] }] });
    expect(await vault.mentions('Alpha.md')).toEqual([{ from: 'B.md', context: 'Alpha is near.' }]);
  });

  it('is not used where it has nothing: null, a call that fails, or no such call', async () => {
    const files = { 'A.md': 'x', 'B.md': 'See [[A]].' };
    for (const index of [{ backlinks: async () => null }, { backlinks: async () => Promise.reject(new Error('host')) }, {}] as StorageNoteIndex[]) {
      const { vault } = folder(files, index);
      vault.listed([{ name: 'A.md', path: 'A.md', kind: 'file' }, { name: 'B.md', path: 'B.md', kind: 'file' }]);
      expect((await vault.backlinks('A.md')).map((b) => b.from)).toEqual(['B.md']);
    }
    expect(await folder(files).vault.mentions('A.md')).toBeUndefined();
  });

  it('comes from the notebook host, its calls only, paths normalised', async () => {
    const notes = {
      list: async () => [],
      listFolders: async () => [],
      index: { backlinks: async () => [{ path: '/B.md', contexts: ['x'] }], graph: 'not a call' },
    } as unknown as NotebookHost;
    const provider = new HostVaultProvider(notes, 'V');
    expect(Object.keys(provider.noteIndex ?? {})).toEqual(['backlinks']);
    expect(await provider.noteIndex!.backlinks!('A.md')).toEqual([{ path: 'B.md', contexts: ['x'] }]);
    expect(new HostVaultProvider({ ...notes, index: undefined } as unknown as NotebookHost, 'V').noteIndex).toBeUndefined();
  });
});
