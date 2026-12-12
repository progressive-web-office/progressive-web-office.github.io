import { describe, expect, it, vi } from 'vitest';
import { hostApplication } from '../src/host';
import { createHostShell } from '../src/host/shell';
import { HostVaultProvider, type HostOutcome, type NotebookHost } from '../src/host/vault-provider';

/** A vault of empty notes; `listing` runs while the host lists them. */
function vault(paths: string[], listing: () => Promise<void> = async () => undefined, byId = new Map(paths.map((path, i) => [`n${i}`, path]))) {
  const no = async (): Promise<HostOutcome> => ({ kind: 'refused' });
  const notes: NotebookHost = {
    list: async () => {
      const listed = [...byId].map(([noteId, path]) => ({ noteId, path }));
      await listing();
      return listed;
    },
    listFolders: async () => [],
    read: async (noteId) => ({ kind: 'opened', noteId, path: byId.get(noteId)!, source: '', revision: 'r' }),
    statNote: async (noteId) => ({ kind: 'stat', noteId, path: byId.get(noteId)!, revision: 'r' }),
    write: async () => ({ kind: 'saved', revision: 'r' }),
    createAt: async (path) => {
      const noteId = `n${byId.size}`;
      byId.set(noteId, path);
      return { kind: 'created', noteId, path, revision: 'r' };
    },
    createFolder: no,
    renameFolder: no,
    deleteFolder: no,
    deleteNote: no,
    renameNote: async ({ noteId, name }) => {
      byId.set(noteId, `${name}.md`);
      return { kind: 'renamed', noteId, path: `${name}.md`, revision: 'r' };
    },
  };
  return new HostVaultProvider(notes, 'V');
}

function shellOver(provider: HostVaultProvider) {
  let current: string | undefined;
  const revealed: string[] = [];
  const shown: string[][] = [];
  const made = createHostShell(provider, {
    current: () => current,
    open: async (path) => void (current = path === 'Refused.md' ? current : path),
    reveal: async (path) => void revealed.push(path),
    refresh: async () => void shown.push((await provider.list('')).map((e) => e.path)),
  });
  return { ...made, revealed, shown };
}

describe('EMBED-007 the shell given to the host application', () => {
  it('tells the open note, the notes and their identifiers', async () => {
    const provider = vault(['B.md', 'A.md']);
    await provider.list('');
    const { shell } = shellOver(provider);
    expect(shell.current()).toBeUndefined();
    expect(shell.notes()).toEqual(['A.md', 'B.md']);
    expect(shell.idOf('B.md')).toBe('n0');
    expect(shell.idOf('None.md')).toBeUndefined();
  });

  it('keeps the notes right after one is created or renamed', async () => {
    const provider = vault(['A.md']);
    await provider.list('');
    const { shell } = shellOver(provider);
    await provider.write('New.md', new Blob(['x']));
    expect(shell.notes()).toEqual(['A.md', 'New.md']);
    await provider.move('A.md', 'Z.md');
    expect(shell.notes()).toEqual(['New.md', 'Z.md']);
    expect(shell.idOf('Z.md')).toBe('n0');
  });

  it('never keeps a listing begun before a change', async () => {
    let release: () => void = () => undefined;
    let wait: Promise<void> | undefined;
    const provider = vault(['A.md'], () => wait ?? Promise.resolve());
    await provider.list('');
    await provider.write('B.md', new Blob(['x']));
    // Two changes, the listing of the first still under way when the second is made.
    wait = new Promise((r) => (release = r));
    const first = provider.write('C.md', new Blob(['x']));
    const second = provider.write('D.md', new Blob(['x']));
    await new Promise((r) => setTimeout(r, 5));
    wait = undefined;
    release();
    await Promise.all([first, second]);
    expect((await provider.list('')).map((e) => e.path)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);
  });

  it('opens a note and says whether it is the one open, and reveals a note', async () => {
    const provider = vault(['A.md', 'Refused.md']);
    await provider.list('');
    const { shell, revealed } = shellOver(provider);
    expect(await shell.open('A.md')).toBe(true);
    expect(shell.current()).toBe('A.md');
    // The user kept the note being edited.
    expect(await shell.open('Refused.md')).toBe(false);
    await shell.reveal('A.md');
    expect(revealed).toEqual(['A.md']);
  });

  it('tells the host of events until it stops listening, whatever one listener does', () => {
    const { shell, emit } = shellOver(vault([]));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const heard: unknown[] = [];
    shell.on('save', () => {
      throw new Error('host');
    });
    const stop = shell.on('save', (e) => heard.push(e));
    emit('save', { path: 'A.md' });
    emit('open', { path: 'B.md' });
    stop();
    emit('save', { path: 'C.md' });
    expect(heard).toEqual([{ path: 'A.md' }]);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it('lists the vault again when the host changed it (EMBED-010)', async () => {
    const byId = new Map([['n0', 'A.md']]);
    const provider = vault([], undefined, byId);
    await provider.list('');
    const { shell, shown } = shellOver(provider);
    byId.set('n9', 'Today.md');
    expect(shell.notes()).toEqual(['A.md']);
    await shell.sync();
    expect(shown).toEqual([['A.md', 'Today.md']]);
    expect(shell.notes()).toEqual(['A.md', 'Today.md']);
    expect(shell.idOf('Today.md')).toBe('n9');
  });

  it('keeps the revision of the note being edited when the vault is listed again (EMBED-010)', async () => {
    const provider = vault(['A.md']);
    let revision = 'r1';
    const bases: string[] = [];
    provider.host.read = async (noteId) => ({ kind: 'opened', noteId, path: 'A.md', source: '', revision });
    provider.host.write = async ({ baseRevision }) => {
      bases.push(baseRevision);
      return baseRevision === revision ? { kind: 'saved', revision } : { kind: 'conflict' };
    };
    await provider.openForEditing('A.md');
    const { shell } = shellOver(provider);
    revision = 'r2';
    await shell.sync();
    await provider.read('A.md');
    await expect(provider.saveEdited('A.md', new Blob(['mine']))).rejects.toMatchObject({ code: 'Conflict' });
    expect(bases).toEqual(['r1']);
  });

  it('is asked for by the host with ready, and the start page with startPage', async () => {
    const notes = vault([]).host;
    const ready = (): void => undefined;
    const startPage = (): void => undefined;
    expect(await hostApplication({ pwoHost: { notes, ready, startPage } })).toEqual({ notes, ready, startPage });
    expect(await hostApplication({ pwoHost: { notes, ready: 'no' } })).toEqual({ notes });
  });
});
