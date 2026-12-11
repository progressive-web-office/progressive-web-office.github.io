import { describe, expect, it } from 'vitest';
import { FolderAtlas } from '../src/folder/atlas/service';
import { noteEntry, type NoteEntry } from '../src/folder/note-index';

describe('EMBED-011 the atlas reads again only the notes whose stamp changed', () => {
  it('keeps a note read while its stamp is the same', async () => {
    let entries: NoteEntry[] = [];
    const read: string[] = [];
    const atlas = new FolderAtlas({
      key: 'stamps-test',
      entries: async () => entries,
      text: async (path) => {
        read.push(path);
        return `Text of ${path}`;
      },
      links: async () => [],
      unresolved: async () => new Map(),
    });
    const note = (path: string, stamp: string): NoteEntry => ({ ...noteEntry(path, ''), stamp });
    entries = [note('A.md', 'a1'), note('B.md', 'b1')];
    await atlas.notes();
    await atlas.notes();
    expect(read).toEqual(['A.md', 'B.md']);
    entries = [note('A.md', 'a1'), note('B.md', 'b2')];
    await atlas.notes();
    expect(read).toEqual(['A.md', 'B.md', 'B.md']);
  });
});
