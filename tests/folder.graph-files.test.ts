import { beforeEach, describe, expect, it } from 'vitest';
import { listFiles, MemoryProvider, type StorageNoteIndex } from '../src/fs';
import { notesGraphData } from '../src/folder/graph';
import { NoteVault } from '../src/folder/vault';
import { filesShown } from '../src/folder/atlas/link-display';
import { HostVaultProvider, type NotebookHost } from '../src/host/vault-provider';

// EMBED-019: the inserted files in the graph of the notes, on request.

describe('EMBED-019 the files of a plain folder, found by PWO', () => {
  it('links each note to the files its pictures, embeds and links name, resolved as its pictures are', async () => {
    const provider = new MemoryProvider('m', 'M', {
      'Home.md': '![A](photo.png), ![[diagram.svg]], [the report](docs/report%20final.pdf), ![](gone.png), [[Other]], ![[board.canvas]]',
      'sub/Other.md': '![](../photo.png) and ![[photo.png]] and again ![](../photo.png)',
      'sub/photo.png': 'x',
      'photo.png': 'x',
      'diagram.svg': '<svg/>',
      'docs/report final.pdf': '%PDF',
      'unused.png': 'x',
      'board.canvas': '{}',
    });
    const vault = new NoteVault(provider);
    expect(await vault.attachments(await listFiles(provider))).toEqual([
      { from: 'Home.md', to: 'photo.png' },
      { from: 'Home.md', to: 'diagram.svg' },
      { from: 'Home.md', to: 'docs/report final.pdf' },
      { from: 'sub/Other.md', to: 'photo.png' },
      { from: 'sub/Other.md', to: 'sub/photo.png' },
    ]);
  });
});

describe('EMBED-019 the files of a host vault, from its index', () => {
  /** A folder with an index of the host whose graph answers with its files when asked; the calls are recorded. */
  function hostFolder(files: Record<string, string>, answer: 'files' | 'null' | 'old') {
    const asked: unknown[][] = [];
    const index: StorageNoteIndex = {
      graph: async (...args: unknown[]) => {
        asked.push(args);
        const withFiles = (args[0] as { attachments?: boolean } | undefined)?.attachments === true;
        if (withFiles && answer === 'null') return null;
        return {
          nodes: [
            { path: 'A.md', kind: 'note' },
            { path: 'B.md', kind: 'note' },
            // Resolved by the host, and in its files; an older host gives the target as written.
            { path: answer === 'old' ? 'pic.png' : 'assets/pic.png', kind: 'attachment' },
            { path: 'Later', kind: 'missing' },
            { path: 'notes.txt', kind: 'attachment' },
          ],
          edges: [[0, 1], [0, 2], [1, 2], [0, 3], [1, 4], [0, 2]],
        };
      },
    };
    const provider = new MemoryProvider('m', 'M', files);
    Object.assign(provider, { noteIndex: index });
    return { vault: new NoteVault(provider), asked };
  }
  const FILES = { 'A.md': '![](assets/pic.png)', 'B.md': '![[pic.png]]', 'assets/pic.png': 'x' };

  it('asks for the files only when they are shown, and keeps those the vault holds', async () => {
    const { vault, asked } = hostFolder(FILES, 'files');
    await vault.links();
    await vault.unresolved();
    // Off: the graph is asked as before, with no argument.
    expect(asked).toEqual([[], []]);
    expect(await vault.attachments(['A.md', 'B.md', 'assets/pic.png'])).toEqual([
      { from: 'A.md', to: 'assets/pic.png' },
      { from: 'B.md', to: 'assets/pic.png' },
    ]);
    expect(asked[2]).toEqual([{ attachments: true }]);
  });

  it('drops the files of an older host, given as written, which the vault does not hold', async () => {
    const { vault } = hostFolder(FILES, 'old');
    expect(await vault.attachments(['A.md', 'B.md', 'assets/pic.png'])).toEqual([]);
  });

  it('uses its own index when the host answers null', async () => {
    const { vault } = hostFolder(FILES, 'null');
    expect(await vault.attachments(['A.md', 'B.md', 'assets/pic.png'])).toEqual([
      { from: 'A.md', to: 'assets/pic.png' },
      { from: 'B.md', to: 'assets/pic.png' },
    ]);
  });

  it('passes the option to the notebook host only when given, keeping a file path it cannot clean as written', async () => {
    const asked: unknown[][] = [];
    const notes = {
      list: async () => [],
      listFolders: async () => [],
      index: {
        graph: async (...args: unknown[]) => (asked.push(args), { nodes: [{ path: '/A.md', kind: 'note' }, { path: '../outside.png', kind: 'attachment' }], edges: [[0, 1]] }),
      },
    } as unknown as NotebookHost;
    const provider = new HostVaultProvider(notes, 'V');
    expect((await provider.noteIndex!.graph!())!.nodes).toEqual([{ path: 'A.md', kind: 'note' }, { path: '../outside.png', kind: 'attachment' }]);
    await provider.noteIndex!.graph!({ attachments: true });
    expect(asked).toEqual([[], [{ attachments: true }]]);
  });
});

describe('EMBED-019 the files drawn in the graph', () => {
  it('adds a node of kind attachment for each file used by a note shown, named with its extension, linked from its notes', () => {
    const data = notesGraphData(
      ['Home.md', 'sub/Other.md'],
      [{ from: 'sub/Other.md', to: 'Home.md' }],
      new Map([
        ['photo.png', [{ from: 'sub/Other.md' }]],
        ['diagram.svg', [{ from: 'Home.md' }]],
        ['gone.png', [{ from: 'Home.md' }]],
        ['Ideas', [{ from: 'Home.md' }]],
      ]),
      [
        { from: 'Home.md', to: 'diagram.svg' },
        { from: 'sub/Other.md', to: 'sub/photo.png' },
        { from: 'Home.md', to: 'sub/photo.png' },
        { from: 'Elsewhere.md', to: 'far.png' },
      ],
    );
    expect(data.nodes).toEqual([
      { id: 'Home.md', label: 'Home' },
      { id: 'sub/Other.md', label: 'Other' },
      { id: 'diagram.svg', label: 'diagram.svg', kind: 'attachment' },
      { id: 'sub/photo.png', label: 'photo.png', kind: 'attachment' },
    ]);
    // The links to files found are drawn to them, not as notes not written yet.
    expect(data.edges).toEqual([
      { from: 'sub/Other.md', to: 'Home.md', kind: 'link', count: 1 },
      { from: 'Home.md', to: 'gone.png', kind: 'unresolved', count: 1 },
      { from: 'Home.md', to: 'Ideas', kind: 'unresolved', count: 1 },
      { from: 'Home.md', to: 'diagram.svg', kind: 'embed', count: 1 },
      { from: 'sub/Other.md', to: 'sub/photo.png', kind: 'embed', count: 1 },
      { from: 'Home.md', to: 'sub/photo.png', kind: 'embed', count: 1 },
    ]);
  });
});

describe('EMBED-019 the choice of showing the files', () => {
  beforeEach(() => localStorage.clear());
  it('is off by default, and kept per folder with the other choices of the graph', () => {
    expect(filesShown('memory')).toBe(false);
    localStorage.setItem('pwo.atlas.links.memory', JSON.stringify({ colour: 'folder', files: true }));
    expect(filesShown('memory')).toBe(true);
    expect(filesShown('other')).toBe(false);
  });
});
