import { describe, expect, it, vi } from 'vitest';
import { MemoryProvider, listFiles, type StorageFiles, type StorageProvider } from '../src/fs';
import { noteEntry } from '../src/folder/note-index';
import { NoteVault } from '../src/folder/vault';
import { copyName, deleteLinkedFile, saveEditedPicture, sha256Hex, storeNewPicture } from '../src/folder/linked-files';

// EMBED-016, EMBED-018: the file of the folder a picture of a note links to, deleted, replaced or copied.

const bytes = async (p: StorageProvider, path: string): Promise<number[]> => [...new Uint8Array(await (await p.read(path)).arrayBuffer())];
const png = (...b: number[]): Blob => new Blob([new Uint8Array(b)]);

describe('EMBED-018 a free name for a copy', () => {
  it('numbers the copy in brackets, after the numbers taken', () => {
    expect(copyName('photo.png', new Set())).toBe('photo (2).png');
    expect(copyName('photo.png', new Set(['photo (2).png']))).toBe('photo (3).png');
    expect(copyName('photo (3).png', new Set())).toBe('photo (4).png');
    expect(copyName('Photo.PNG', new Set(['photo (2).png']))).toBe('Photo (3).PNG');
    expect(copyName('README', new Set())).toBe('README (2)');
  });

  it('computes the SHA-256 of bytes, in hexadecimal', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('EMBED-018 the notes using a file of a plain folder', () => {
  it('keeps the files a note names: pictures, HTML pictures, embeds and links, not notes nor addresses', () => {
    const e = noteEntry('notes/a.md', '![x](../img/p%20q.png) <img src="b.jpg"> ![[c.png|200]] [[d.pdf]] [doc](e.pdf#page=2) [n](other.md) ![w](https://x.org/y.png) [[Note]]');
    expect(e.files).toEqual(['../img/p q.png', 'b.jpg', 'c.png', 'd.pdf', 'e.pdf']);
  });

  it('counts the notes whose links resolve to the file', async () => {
    const provider = new MemoryProvider('m', 'M', {
      'a.md': '![](img/photo.png)',
      'b.md': '![[photo.png]] and again ![[photo.png]]',
      'sub/c.md': '![](../img/photo.png)',
      'sub/d.md': '![](photo.png)',
      'sub/photo.png': 'other',
      'img/photo.png': 'p',
    });
    const vault = new NoteVault(provider);
    const files = await listFiles(provider);
    expect(await vault.notesUsing('img/photo.png', files)).toEqual(['a.md', 'b.md', 'sub/c.md']);
    expect(await vault.notesUsing('sub/photo.png', files)).toEqual(['sub/d.md']);
  });

  it('asks the host of the storage when it keeps the files', async () => {
    const provider = new MemoryProvider('m', 'M', { 'a.md': '![](photo.png)' });
    Object.assign(provider, { insertedFiles: { uses: async () => [{ path: 'x.md', contexts: [] }, { path: 'y.md', contexts: [] }] } });
    expect(await new NoteVault(provider).notesUsing('photo.png', [])).toEqual(['x.md', 'y.md']);
    Object.assign(provider, { insertedFiles: { uses: async () => null } });
    expect(await new NoteVault(provider).notesUsing('photo.png', [])).toBeUndefined();
  });
});

describe('EMBED-018 an edited picture linked to a file of a plain folder', () => {
  const setup = () => {
    const provider = new MemoryProvider('m', 'M', { 'notes/a.md': '![](../img/photo.png)', 'notes/b.md': '![](../img/photo.png)', 'img/photo.png': png(1, 2), 'notes/photo (2).png': png(7) });
    return { provider, vault: new NoteVault(provider) };
  };

  it('replaces the file, telling how many notes use it; the link stays', async () => {
    const { provider, vault } = setup();
    const choose = vi.fn(async () => 'replace' as const);
    const src = await saveEditedPicture({ provider, vault, files: await listFiles(provider), note: 'notes/a.md', src: '../img/photo.png', edited: { bytes: new Uint8Array([3]), mediaType: 'image/png' }, original: new Uint8Array([1, 2]), choose });
    expect(src).toBe('../img/photo.png');
    expect(choose).toHaveBeenCalledWith('photo.png', 2);
    expect(await bytes(provider, 'img/photo.png')).toEqual([3]);
  });

  it('saves a copy next to the note, with a free name, and links only this note to it', async () => {
    const { provider, vault } = setup();
    const src = await saveEditedPicture({ provider, vault, files: await listFiles(provider), note: 'notes/a.md', src: '../img/photo.png', edited: { bytes: new Uint8Array([4]), mediaType: 'image/png' }, original: new Uint8Array([1, 2]), choose: async () => 'copy' });
    expect(src).toBe('photo (3).png');
    expect(await bytes(provider, 'notes/photo (3).png')).toEqual([4]);
    expect(await bytes(provider, 'img/photo.png')).toEqual([1, 2]);
  });

  it('gives the copy the extension of its new type', async () => {
    const provider = new MemoryProvider('m', 'M', { 'a.md': '![](anim.gif)', 'anim.gif': png(1) });
    const src = await saveEditedPicture({ provider, vault: new NoteVault(provider), files: await listFiles(provider), note: 'a.md', src: 'anim.gif', edited: { bytes: new Uint8Array([4]), mediaType: 'image/png' }, original: new Uint8Array([1]), choose: async () => 'copy' });
    expect(src).toBe('anim (2).png');
  });

  it('changes nothing when cancelled, and tells when the link names no file of the folder', async () => {
    const { provider, vault } = setup();
    const files = await listFiles(provider);
    const edited = { bytes: new Uint8Array([3]), mediaType: 'image/png' };
    expect(await saveEditedPicture({ provider, vault, files, note: 'notes/a.md', src: '../img/photo.png', edited, original: new Uint8Array([1, 2]), choose: async () => null })).toBeNull();
    expect(await bytes(provider, 'img/photo.png')).toEqual([1, 2]);
    expect(await saveEditedPicture({ provider, vault, files, note: 'notes/a.md', src: 'gone.png', edited, original: new Uint8Array([1, 2]), choose: async () => 'replace' })).toBeUndefined();
  });
});

describe('EMBED-016 EMBED-018 the files kept by the host application', () => {
  /** A storage whose host keeps the inserted files. */
  const hosted = (initial: Record<string, number[]>, uses: string[] = ['a.md']) => {
    const store = new Map<string, Uint8Array>(Object.entries(initial).map(([k, v]) => [k, new Uint8Array(v)]));
    const calls: string[] = [];
    const files: StorageFiles = {
      list: async () => [...store.keys()],
      read: async (p) => store.get(p) ?? null,
      uses: async () => uses.map((path) => ({ path, contexts: [] })),
      delete: async (p) => (calls.push(`delete ${p}`), { kind: 'deleted', path: p }),
      write: async (p, b, base) => {
        calls.push(`write ${p} ${base ?? '-'}`);
        if (base !== undefined) {
          if (!store.has(p) || (await sha256Hex(store.get(p)!)) !== base) return { kind: 'conflict' };
        } else if (store.has(p)) return { kind: 'exists' };
        // The host stores a copy under the name it chose.
        const stored = p.replace('(2)', '(two)');
        store.set(stored, b);
        return { kind: 'saved', path: stored };
      },
    };
    const provider = new MemoryProvider('m', 'M', { 'a.md': '![](photo.png)' });
    Object.assign(provider, { insertedFiles: files });
    return { provider, store, calls, vault: new NoteVault(provider) };
  };

  it('replaces the file only over the bytes read, the notes using it counted by the host', async () => {
    const h = hosted({ 'photo.png': [1, 2] }, ['a.md', 'b.md', 'c.md']);
    const choose = vi.fn(async () => 'replace' as const);
    const src = await saveEditedPicture({ ...h, files: ['a.md', 'photo.png'], note: 'a.md', src: 'photo.png', edited: { bytes: new Uint8Array([3]), mediaType: 'image/png' }, original: new Uint8Array([1, 2]), choose });
    expect(src).toBe('photo.png');
    expect(choose).toHaveBeenCalledWith('photo.png', 3);
    expect(h.calls).toEqual([`write photo.png ${await sha256Hex(new Uint8Array([1, 2]))}`]);
    expect([...h.store.get('photo.png')!]).toEqual([3]);
    // Changed in the vault since it was read: not replaced, the user told.
    await expect(saveEditedPicture({ ...h, files: ['a.md', 'photo.png'], note: 'a.md', src: 'photo.png', edited: { bytes: new Uint8Array([4]), mediaType: 'image/png' }, original: new Uint8Array([1, 2]), choose })).rejects.toThrow(/changed/);
    expect([...h.store.get('photo.png')!]).toEqual([3]);
  });

  it('creates the copy through the host, trying the next name when one is taken, and links the stored path', async () => {
    const h = hosted({ 'photo.png': [1], 'photo (2).png': [2] });
    const src = await saveEditedPicture({ ...h, files: ['a.md', 'photo.png'], note: 'a.md', src: 'photo.png', edited: { bytes: new Uint8Array([3]), mediaType: 'image/png' }, original: new Uint8Array([1]), choose: async () => 'copy' });
    expect(h.calls).toEqual(['write photo (2).png -', 'write photo (3).png -']);
    expect(src).toBe('photo (3).png');
    const h2 = hosted({ 'photo.png': [1] });
    expect(await saveEditedPicture({ ...h2, files: ['a.md', 'photo.png'], note: 'a.md', src: 'photo.png', edited: { bytes: new Uint8Array([3]), mediaType: 'image/png' }, original: new Uint8Array([1]), choose: async () => 'copy' })).toBe('photo (two).png');
  });

  it('deletes the file through the storage, which asks the user', async () => {
    const remove = vi.fn(async () => undefined);
    const provider = { remove, asksBeforeRemoving: () => true } as unknown as StorageProvider;
    expect(await deleteLinkedFile(provider, ['a.md', 'img/photo.png'], 'a.md', 'img/photo.png')).toBe('deleted');
    expect(remove).toHaveBeenCalledWith('img/photo.png');
    const { FsError } = await import('../src/fs');
    remove.mockRejectedValueOnce(new FsError('Cancelled', 'img/photo.png'));
    expect(await deleteLinkedFile(provider, ['a.md', 'img/photo.png'], 'a.md', 'img/photo.png')).toBe('cancelled');
    remove.mockRejectedValueOnce(new FsError('Permission', 'img/photo.png'));
    await expect(deleteLinkedFile(provider, ['a.md', 'img/photo.png'], 'a.md', 'img/photo.png')).rejects.toThrow(/refused/);
    await expect(deleteLinkedFile(provider, ['a.md'], 'a.md', 'gone.png')).rejects.toThrow(/gone\.png/);
    // A storage that does not ask: never deleted from here.
    await expect(deleteLinkedFile({ remove } as unknown as StorageProvider, ['a.md', 'img/photo.png'], 'a.md', 'img/photo.png')).rejects.toThrow();
    expect(remove).toHaveBeenCalledTimes(3);
  });
});

describe('EMBED-023 a new picture of a note kept as a file next to it', () => {
  it('writes it next to the note under a free name, and gives the link the note writes', async () => {
    const provider = new MemoryProvider('m', 'M', { 'notes/a.md': '# A', 'notes/Drawing.svg': 'taken', 'other/drawing (2).svg': 'elsewhere' });
    const svg = new TextEncoder().encode('<svg/>');
    expect(await storeNewPicture({ provider, note: 'notes/a.md', bytes: svg, mediaType: 'image/svg+xml', name: 'drawing.svg' })).toBe('drawing (2).svg');
    expect(new TextDecoder().decode(new Uint8Array(await (await provider.read('notes/drawing (2).svg')).arrayBuffer()))).toBe('<svg/>');
    expect(await storeNewPicture({ provider, note: 'notes/a.md', bytes: svg, mediaType: 'image/svg+xml', name: 'drawing.svg' })).toBe('drawing (3).svg');
    // At the root, under its own name when it is free; the extension of its type.
    expect(await storeNewPicture({ provider, note: 'b.md', bytes: new Uint8Array([1]), mediaType: 'image/png', name: 'painting' })).toBe('painting.png');
    expect(await bytes(provider, 'painting.png')).toEqual([1]);
  });

  it('writes it through the host as a new file, trying the next name when one is taken, and links the path stored', async () => {
    const store = new Map<string, Uint8Array>();
    const calls: string[] = [];
    const files: StorageFiles = {
      list: async () => [...store.keys()],
      read: async (p) => store.get(p) ?? null,
      uses: async () => null,
      delete: async (p) => ({ kind: 'deleted', path: p }),
      write: async (p, b, base) => {
        calls.push(`write ${p} ${base ?? 'new'}`);
        // The host puts it where its settings say.
        const at = p.replace('notes/', 'notes/attachments/');
        if (store.has(at)) return { kind: 'exists' };
        store.set(at, b);
        return { kind: 'saved', path: at };
      },
    };
    const provider = new MemoryProvider('m', 'M', { 'notes/a.md': '# A' });
    Object.assign(provider, { insertedFiles: files });
    expect(await storeNewPicture({ provider, note: 'notes/a.md', bytes: new Uint8Array([1]), mediaType: 'image/svg+xml', name: 'drawing.svg' })).toBe('attachments/drawing.svg');
    expect(calls).toEqual(['write notes/drawing.svg new']);
    calls.length = 0;
    expect(await storeNewPicture({ provider, note: 'notes/a.md', bytes: new Uint8Array([2]), mediaType: 'image/svg+xml', name: 'drawing.svg' })).toBe('attachments/drawing (2).svg');
    expect(calls).toEqual(['write notes/drawing.svg new', 'write notes/drawing (2).svg new']);
    // Refused by the host: a message to show.
    files.write = async () => ({ kind: 'refused' });
    await expect(storeNewPicture({ provider, note: 'notes/a.md', bytes: new Uint8Array([3]), mediaType: 'image/png', name: 'painting.png' })).rejects.toThrow(/painting/);
  });
});
