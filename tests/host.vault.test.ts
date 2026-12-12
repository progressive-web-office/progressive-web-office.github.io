import { describe, expect, it } from 'vitest';
import { FsError } from '../src/fs/types';
import { copy } from '../src/fs/walk';
import { hostApplication } from '../src/host';
import { HostVaultProvider, isNotebookHost, type NotebookHost, type HostOutcome } from '../src/host/vault-provider';

/** A notebook host in memory, with the outcomes of the Ardoisix host contract. */
function fakeHost(notes: Record<string, string>, folders: string[] = [], stamps = false) {
  let seq = 0;
  const byId = new Map<string, { path: string; source: string; revision: string }>();
  const dirs = new Set(folders);
  const rev = () => `r${++seq}`;
  for (const [path, source] of Object.entries(notes)) byId.set(`n${++seq}`, { path, source, revision: rev() });
  const calls: string[] = [];
  let refuse = false;
  let fail = false;
  const find = (id: string) => byId.get(id);
  const guard = (): HostOutcome | undefined => (refuse ? { kind: 'refused' } : fail ? { kind: 'failed' } : undefined);
  const host: NotebookHost = {
    list: async () => [...byId].map(([noteId, n]) => ({ noteId, path: n.path, ...(stamps ? { stamp: n.revision } : {}) })),
    listFolders: async () => [...dirs],
    read: async (noteId) => {
      const n = find(noteId);
      return n ? { kind: 'opened', noteId, path: n.path, source: n.source, revision: n.revision } : { kind: 'refused' };
    },
    statNote: async (noteId) => {
      const n = find(noteId);
      return n ? { kind: 'stat', noteId, path: n.path, revision: n.revision } : { kind: 'refused' };
    },
    write: async ({ noteId, baseRevision, source }) => {
      calls.push(`write ${noteId} ${baseRevision}`);
      const n = find(noteId);
      if (!n) return { kind: 'refused' };
      const blocked = guard();
      if (blocked) return blocked;
      if (n.revision !== baseRevision) return { kind: 'conflict' };
      n.source = source;
      n.revision = rev();
      return { kind: 'saved', revision: n.revision };
    },
    createAt: async (path) => {
      calls.push(`createAt ${path}`);
      const noteId = `n${++seq}`;
      const revision = rev();
      byId.set(noteId, { path, source: '', revision });
      return { kind: 'created', noteId, path, revision };
    },
    createFolder: async (path) => {
      calls.push(`createFolder ${path}`);
      dirs.add(path);
      return { kind: 'created', path };
    },
    renameFolder: async (path, name) => {
      calls.push(`renameFolder ${path} ${name}`);
      const to = [...path.split('/').slice(0, -1), name].join('/');
      dirs.delete(path);
      dirs.add(to);
      for (const n of byId.values()) if (n.path.startsWith(`${path}/`)) n.path = to + n.path.slice(path.length);
      return { kind: 'renamed', path: to };
    },
    deleteFolder: async (path) => {
      calls.push(`deleteFolder ${path}`);
      dirs.delete(path);
      for (const [id, n] of byId) if (n.path.startsWith(`${path}/`)) byId.delete(id);
      return { kind: 'deleted', path, notes: 0 };
    },
    renameNote: async ({ noteId, baseRevision, name }) => {
      calls.push(`renameNote ${noteId} ${baseRevision} ${name}`);
      const n = find(noteId);
      if (!n || n.revision !== baseRevision) return { kind: 'conflict' };
      const ext = n.path.slice(n.path.lastIndexOf('.'));
      n.path = [...n.path.split('/').slice(0, -1), `${name}${ext}`].join('/');
      n.revision = rev();
      return { kind: 'renamed', noteId, path: n.path, revision: n.revision };
    },
    deleteNote: async ({ noteId, baseRevision }) => {
      calls.push(`deleteNote ${noteId} ${baseRevision}`);
      const n = find(noteId);
      if (!n || n.revision !== baseRevision) return { kind: 'conflict' };
      byId.delete(noteId);
      return { kind: 'deleted', noteId, path: n.path };
    },
  };
  return {
    host,
    calls,
    /** The note at `path` changed by another program. */
    editElsewhere: (path: string, source: string) => {
      const n = [...byId.values()].find((x) => x.path === path)!;
      n.source = source;
      n.revision = rev();
    },
    source: (path: string) => [...byId.values()].find((x) => x.path === path)?.source,
    refuse: (on: boolean) => void (refuse = on),
    fail: (on: boolean) => void (fail = on),
  };
}

const text = (b: Blob) => b.text();

describe('EMBED-004 the vault of a host application as the folder', () => {
  it('recognises a notebook host', () => {
    expect(isNotebookHost(fakeHost({}).host)).toBe(true);
    expect(isNotebookHost({ list: () => [] })).toBe(false);
    expect(isNotebookHost(undefined)).toBe(false);
  });

  it('lists the folders and notes of the vault, folders first', async () => {
    const { host } = fakeHost({ 'Home.md': '# Home', 'Projects/Plan.md': 'plan', 'Projects/Board.canvas': '{}' }, ['Empty']);
    const p = new HostVaultProvider(host, 'My vault');
    expect(p.label).toBe('My vault');
    expect(p.capabilities.write).toBe(true);
    expect((await p.list('')).map((e) => `${e.kind}:${e.path}`)).toEqual(['directory:Empty', 'directory:Projects', 'file:Home.md']);
    expect((await p.list('Projects')).map((e) => e.name)).toEqual(['Board.canvas', 'Plan.md']);
    expect(await text(await p.read('Projects/Plan.md'))).toBe('plan');
    await expect(p.read('Nope.md')).rejects.toMatchObject({ code: 'NotFound' });
  });
});

describe('EMBED-005 saving through the host', () => {
  it('writes with the revision last read, and the next save with the new one', async () => {
    const f = fakeHost({ 'Home.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    await p.read('Home.md');
    await p.write('Home.md', new Blob(['b']));
    await p.write('Home.md', new Blob(['c']));
    expect(f.source('Home.md')).toBe('c');
    expect(f.calls).toEqual(['write n1 r2', 'write n1 r3']);
  });

  it('never overwrites a newer revision: a change made elsewhere is a conflict, and the vault keeps it', async () => {
    const f = fakeHost({ 'Home.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    await p.read('Home.md');
    f.editElsewhere('Home.md', 'theirs');
    const err = await p.write('Home.md', new Blob(['mine'])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FsError);
    expect((err as FsError).code).toBe('Conflict');
    expect(f.source('Home.md')).toBe('theirs');
    // Read again, the save goes through.
    await p.read('Home.md');
    await p.write('Home.md', new Blob(['mine']));
    expect(f.source('Home.md')).toBe('mine');
  });

  it('tells a refusal from a failure', async () => {
    const f = fakeHost({ 'Home.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    await p.read('Home.md');
    f.refuse(true);
    await expect(p.write('Home.md', new Blob(['b']))).rejects.toMatchObject({ code: 'Permission' });
    f.refuse(false);
    f.fail(true);
    const failed = await p.write('Home.md', new Blob(['b'])).catch((e: unknown) => e);
    expect(failed).not.toBeInstanceOf(FsError);
    expect(String(failed)).toMatch(/could not/i);
    expect(f.source('Home.md')).toBe('a');
  });

  it('creates a new note through the host, then writes it', async () => {
    const f = fakeHost({});
    const p = new HostVaultProvider(f.host, 'V');
    await p.write('Ideas/New.md', new Blob(['hello']));
    expect(f.calls[0]).toBe('createAt Ideas/New.md');
    expect(f.source('Ideas/New.md')).toBe('hello');
  });

  it('refuses files that are not notes: the host keeps notes only', async () => {
    const p = new HostVaultProvider(fakeHost({}).host, 'V');
    await expect(p.write('photo.png', new Blob(['x']))).rejects.toMatchObject({ code: 'ReadOnly' });
  });

  it('updates an existing note from its revision, a change elsewhere meanwhile refused', async () => {
    const f = fakeHost({ 'Home.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    await p.updateExisting('Home.md', async (b) => new Blob([`${await b.text()}+`]));
    expect(f.source('Home.md')).toBe('a+');
    await expect(
      p.updateExisting('Home.md', async (b) => {
        f.editElsewhere('Home.md', 'theirs');
        return new Blob([`${await b.text()}!`]);
      }),
    ).rejects.toMatchObject({ code: 'Conflict' });
    expect(f.source('Home.md')).toBe('theirs');
  });
});

describe('EMBED-005 the note being edited keeps the revision it was opened with', () => {
  it('is a conflict even when the index read the newer note meanwhile', async () => {
    const f = fakeHost({ 'Home.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    expect(await text(await p.openForEditing('Home.md'))).toBe('a');
    f.editElsewhere('Home.md', 'theirs');
    await p.read('Home.md');
    await expect(p.saveEdited('Home.md', new Blob(['mine']))).rejects.toMatchObject({ code: 'Conflict' });
    expect(f.source('Home.md')).toBe('theirs');
    // Opened again, then saved twice: each save follows the last.
    await p.openForEditing('Home.md');
    await p.saveEdited('Home.md', new Blob(['mine']));
    await p.saveEdited('Home.md', new Blob(['mine 2']));
    expect(f.source('Home.md')).toBe('mine 2');
  });

  it('follows a rename of the note or of its folder, without hiding a change made elsewhere', async () => {
    const f = fakeHost({ 'A/Home.md': 'a' }, ['A']);
    const p = new HostVaultProvider(f.host, 'V');
    await p.openForEditing('A/Home.md');
    await p.move('A/Home.md', 'A/Start.md');
    await p.move('A', 'B');
    await p.saveEdited('B/Start.md', new Blob(['mine']));
    expect(f.source('B/Start.md')).toBe('mine');
    f.editElsewhere('B/Start.md', 'theirs');
    await p.read('B/Start.md');
    await p.move('B/Start.md', 'B/End.md');
    await expect(p.saveEdited('B/End.md', new Blob(['mine 2']))).rejects.toMatchObject({ code: 'Conflict' });
    expect(f.source('B/End.md')).toBe('theirs');
  });
});

describe('EMBED-011 the stamps of the notes', () => {
  it('are given with the notes listed, when the host gives them', async () => {
    const p = new HostVaultProvider(fakeHost({ 'A.md': 'a' }, [], true).host, 'V');
    expect(await p.list('')).toEqual([{ name: 'A.md', path: 'A.md', kind: 'file', stamp: 'r2' }]);
    const q = new HostVaultProvider(fakeHost({ 'A.md': 'a' }).host, 'V');
    expect(await q.list('')).toEqual([{ name: 'A.md', path: 'A.md', kind: 'file' }]);
  });
});

describe('EMBED-004 the list of the vault', () => {
  it('is never one begun before a change', async () => {
    const f = fakeHost({ 'A.md': 'a' });
    const p = new HostVaultProvider(f.host, 'V');
    const list = f.host.list;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let slow = true;
    f.host.list = async () => {
      const listed = await list();
      if (slow) await gate;
      return listed;
    };
    // Asked for before the folder is made, answered after.
    const asked = p.list('');
    await f.host.createAt('New/B.md');
    p.invalidate();
    slow = false;
    release();
    expect((await asked).map((e) => e.path)).toEqual(['New', 'A.md']);
  });
});

describe('EMBED-006 notes and folders changed through the host', () => {
  it('renames a note in its folder, renames and deletes folders, creates a folder', async () => {
    const f = fakeHost({ 'A/Old.md': 'x', 'A/B/Deep.md': 'y' }, ['A', 'A/B']);
    const p = new HostVaultProvider(f.host, 'V');
    await p.move('A/Old.md', 'A/New.md');
    expect(f.calls.at(-1)).toMatch(/^renameNote n1 r\d+ New$/);
    expect(await text(await p.read('A/New.md'))).toBe('x');
    await p.mkdir('C');
    expect(f.calls.at(-1)).toBe('createFolder C');
    await p.move('A/B', 'A/D');
    expect(f.calls.at(-1)).toBe('renameFolder A/B D');
    expect(await text(await p.read('A/D/Deep.md'))).toBe('y');
    await p.remove('A/D', { recursive: true });
    expect(f.calls.at(-1)).toBe('deleteFolder A/D');
  });

  it('duplicates a note as a new one the host creates', async () => {
    const f = fakeHost({ 'A/Note.md': 'x' }, ['A']);
    const p = new HostVaultProvider(f.host, 'V');
    await copy(p, 'A/Note.md', p, 'A/Note 2.md');
    expect(f.calls[0]).toBe('createAt A/Note 2.md');
    expect(f.source('A/Note 2.md')).toBe('x');
    expect(f.source('A/Note.md')).toBe('x');
  });

  it('deletes a note with its revision, and refuses moving to another folder', async () => {
    const f = fakeHost({ 'A/Note.md': 'x' }, ['A', 'B']);
    const p = new HostVaultProvider(f.host, 'V');
    await expect(p.move('A/Note.md', 'B/Note.md')).rejects.toMatchObject({ code: 'Invalid' });
    await p.remove('A/Note.md');
    expect(f.calls.at(-1)).toMatch(/^deleteNote n1 r\d+$/);
    await expect(p.read('A/Note.md')).rejects.toMatchObject({ code: 'NotFound' });
  });
});

describe('EMBED-004 the host application PWO runs in', () => {
  it('is read from pwoHost, or a promise of it, and absent in a browser', async () => {
    const notes = fakeHost({}).host;
    expect(await hostApplication({})).toBeUndefined();
    expect(await hostApplication({ pwoHost: { notes, label: 'Mine' } })).toEqual({ notes, label: 'Mine' });
    expect(await hostApplication({ pwoHost: Promise.resolve({ notes }) })).toEqual({ notes });
    await expect(hostApplication({ pwoHost: { notes: {} } })).rejects.toThrow(/EMBED-004/);
  });
});
