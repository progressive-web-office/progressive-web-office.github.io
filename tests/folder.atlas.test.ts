import { describe, expect, it } from 'vitest';
import { atlasEdges, atlasNote, noteBody, structureInput, variableOf } from '../src/folder/atlas/input';
import { meaningOn, setMeaning } from '../src/folder/atlas/service';
import type { NoteEntry } from '../src/folder/note-index';

const entry = (path: string, extra: Partial<NoteEntry> = {}): NoteEntry => ({ path, aliases: [], tags: [], links: [], props: [], tasks: [], ...extra });

describe('ATLAS-001 the notes of a folder as the data of the atlas', () => {
  it('gives each note its title, folder, tags, date, properties, text without front matter and headings', () => {
    const n = atlasNote(entry('Cours/Séance 1.md', { tags: ['ia', 'cours/s1'], aliases: ['S1'], modified: 1700, props: [['niveau', 0, 'L1'], ['mots', 0, 'a'], ['mots', 1, 'b']] }), '---\ntitle: X\n---\n# Intro\n\nTexte.\n\n## Suite\n\nFin.\n');
    expect(n).toMatchObject({ id: 'Cours/Séance 1.md', title: 'Séance 1', folder: 'Cours', tags: ['ia', 'cours/s1'], aliases: ['S1'], dates: { modified: 1700 }, properties: { niveau: 'L1', mots: ['a', 'b'] }, linkSpans: [] });
    expect(n.text.startsWith('# Intro')).toBe(true);
    expect(n.sections.map((s) => [s.heading, s.level, n.text.slice(s.start, s.end).split('\n')[0]])).toEqual([
      ['Intro', 1, '# Intro'],
      ['Suite', 2, '## Suite'],
    ]);
    expect(atlasNote(entry('Top.md'), 'x')).toMatchObject({ folder: '', dates: {} });
    expect(noteBody('no front matter').sections).toEqual([]);
  });

  it('counts links to notes not written yet by note, and leaves out notes not shown and loops', () => {
    const edges = atlasEdges(['a.md', 'b.md'], [{ from: 'a.md', to: 'b.md' }, { from: 'a.md', to: 'a.md' }, { from: 'a.md', to: 'z.md' }], new Map([['Ghost', [{ from: 'a.md' }, { from: 'a.md' }, { from: 'x.md' }]]]));
    expect(edges).toEqual([
      { from: 'a.md', to: 'b.md', kind: 'link', count: 1 },
      { from: 'a.md', to: 'Ghost', kind: 'unresolved', count: 2 },
    ]);
  });
});

describe('ATLAS-006, ATLAS-008 variables and structure', () => {
  const notes = [atlasNote(entry('A/x.md', { tags: ['t1'], modified: 5 }), ''), atlasNote(entry('y.md'), '')];
  it('gives the value of each note for the variable chosen', () => {
    expect(variableOf(notes, 'folder', () => undefined, () => 0)).toEqual(['A', '/']);
    expect(variableOf(notes, 'tag', () => undefined, () => 0)).toEqual(['t1', null]);
    expect(variableOf(notes, 'group', (id) => (id === 'y.md' ? 'G' : undefined), () => 0)).toEqual([null, 'G']);
    expect(variableOf(notes, 'links', () => undefined, (id) => id.length)).toEqual([6, 4]);
    const dates = variableOf(notes, 'modified', () => undefined, () => 0) as number[];
    expect(dates[0]).toBe(5);
    expect(Number.isNaN(dates[1])).toBe(true);
  });
  it('gives the folders and first tags for the structure report', () => {
    expect(structureInput(notes)).toEqual({ folders: { 'A/x.md': 'A', 'y.md': '' }, tags: { 'A/x.md': 't1', 'y.md': null } });
  });
});

describe('ATLAS-001 the meaning of the notes, off by default, by folder', () => {
  it('is kept in this browser for each folder', () => {
    localStorage.clear();
    expect(meaningOn('fsa:Notes')).toBe(false);
    setMeaning('fsa:Notes', true);
    expect(meaningOn('fsa:Notes')).toBe(true);
    expect(meaningOn('zip:other.zip')).toBe(false);
    setMeaning('fsa:Notes', false);
    expect(meaningOn('fsa:Notes')).toBe(false);
  });
});
