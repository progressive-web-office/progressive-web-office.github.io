import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RelationsElement } from '@semanticatlas/core';
import { localNodes, meaningCount, notesGraphData, withMeaning, type NotesGraph } from '../src/folder/graph';
import { linkDisplay, meaningChoice } from '../src/folder/atlas/link-display';
import { FolderAtlas, RELATED_CENTILE, setMeaning } from '../src/folder/atlas/service';
import { noteEntry } from '../src/folder/note-index';

// EMBED-021: the notes of the graph linked to the notes closest to them in meaning, on request.

/** Five notes, one file; A links to B, A inserts the file. */
function graph(): NotesGraph {
  return notesGraphData(
    ['A.md', 'B.md', 'C.md', 'D.md', 'E.md'],
    [{ from: 'A.md', to: 'B.md' }],
    new Map([['Later', [{ from: 'C.md' }]]]),
    [{ from: 'A.md', to: 'pic.png' }],
  );
}

describe('EMBED-021 the links by meaning of the graph', () => {
  it('are a list of pairs of node indexes apart from the written links, once per pair of notes', () => {
    const g = graph();
    const near: Record<string, string[]> = { 'C.md': ['D.md', 'E.md'], 'D.md': ['C.md', 'E.md'], 'E.md': ['D.md'] };
    const out = withMeaning(g, (id) => near[id] ?? [], 3);
    // C–D asked from both sides, D–E too: each pair once, the smaller index first.
    expect(out.meaning).toEqual([
      [2, 3],
      [2, 4],
      [3, 4],
    ]);
    // The written links are left as they were: never mixed with the links by meaning.
    expect(out.edges).toEqual(g.edges);
    expect(out.nodes).toEqual(g.nodes);
    expect(g.meaning).toBeUndefined();
  });

  it('leave out a pair already linked by a written link, in either direction', () => {
    const near: Record<string, string[]> = { 'A.md': ['B.md', 'C.md'], 'B.md': ['A.md'] };
    expect(withMeaning(graph(), (id) => near[id] ?? [], 3).meaning).toEqual([[0, 2]]);
  });

  it('link notes only: not the files, the notes not written yet, notes not in the graph or a note to itself', () => {
    const g = graph();
    const asked: string[] = [];
    const out = withMeaning(
      g,
      (id) => {
        asked.push(id);
        return id === 'C.md' ? ['C.md', 'pic.png', 'Later', 'Elsewhere.md', 'E.md'] : [];
      },
      3,
    );
    expect(out.meaning).toEqual([[2, 4]]);
    // The files are not asked for their neighbours.
    expect(asked).toEqual(['A.md', 'B.md', 'C.md', 'D.md', 'E.md']);
  });

  it('take the closest notes first, from 1 to 10 of them, 3 by default', () => {
    const many = Array.from({ length: 14 }, (_, i) => `N${i}.md`);
    const g = notesGraphData(many, [], new Map());
    const closest = (id: string) => (id === 'N0.md' ? many.slice(1) : []);
    expect(withMeaning(g, closest, 2).meaning).toEqual([
      [0, 1],
      [0, 2],
    ]);
    expect(withMeaning(g, closest, 0).meaning).toEqual([[0, 1]]);
    expect(withMeaning(g, closest, 25).meaning).toHaveLength(10);
    expect(withMeaning(g, closest, Number.NaN).meaning).toHaveLength(3);
    expect([0, 1, 2.6, 10, 11, Number.NaN, '4', undefined].map(meaningCount)).toEqual([1, 1, 3, 10, 10, 3, 4, 3]);
  });

  it('a written link to a close note takes its place without the next closest replacing it', () => {
    const near: Record<string, string[]> = { 'A.md': ['B.md', 'C.md', 'D.md'] };
    expect(withMeaning(graph(), (id) => near[id] ?? [], 2).meaning).toEqual([[0, 2]]);
  });
});

describe('EMBED-021 the local graph follows the links by meaning', () => {
  it('reaches the notes within the depth by written links in either direction and by links by meaning', () => {
    const g = withMeaning(graph(), (id) => (id === 'B.md' ? ['D.md'] : id === 'D.md' ? ['E.md'] : []), 3);
    expect([...localNodes(g, 'A.md', 1)].sort()).toEqual(['A.md', 'B.md', 'pic.png']);
    expect([...localNodes(g, 'A.md', 2)].sort()).toEqual(['A.md', 'B.md', 'D.md', 'pic.png']);
    expect([...localNodes(g, 'E.md', 2)].sort()).toEqual(['B.md', 'D.md', 'E.md']);
    // Without links by meaning, only the written links.
    expect([...localNodes(graph(), 'D.md', 3)]).toEqual(['D.md']);
  });
});

describe('EMBED-021 the choice of the links by meaning', () => {
  beforeEach(() => localStorage.clear());

  it('is off by default with 3 notes, and kept per folder with the other choices of the graph', () => {
    expect(meaningChoice('memory')).toEqual({ shown: false, count: 3 });
    localStorage.setItem('pwo.atlas.links.memory', JSON.stringify({ colour: 'folder', meaning: true, meaningCount: 7 }));
    expect(meaningChoice('memory')).toEqual({ shown: true, count: 7 });
    localStorage.setItem('pwo.atlas.links.memory', JSON.stringify({ meaning: true, meaningCount: 40 }));
    expect(meaningChoice('memory')).toEqual({ shown: true, count: 10 });
    expect(meaningChoice('other')).toEqual({ shown: false, count: 3 });
  });

  /** A stand-in for `<sa-relations>`: its data, and the overlays and styles last given. */
  function element(data: NotesGraph) {
    const el = { data, overlays: [] as unknown[], setNodeStyles: vi.fn(), setOverlays: vi.fn((o: unknown[]) => (el.overlays = o)) };
    return el;
  }

  it('is disabled and says why while the meaning of the notes is off', () => {
    const el = element(graph());
    const change = vi.fn();
    const view = linkDisplay(el as unknown as RelationsElement, undefined, () => 0, 'memory', undefined, undefined, { available: false, change });
    const box = [...view.element.querySelectorAll('label')].find((l) => l.textContent?.includes('Links by meaning'))!.querySelector('input')!;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(view.element.textContent).toContain('Turn on the meaning of the notes');
  });

  it('keeps the choice and the number of notes, and draws the pairs given, dashed, with an entry in the legend', () => {
    localStorage.setItem('pwo.atlas.links.memory', JSON.stringify({ meaning: true, meaningCount: 2 }));
    const el = element(graph());
    const change = vi.fn();
    const view = linkDisplay(el as unknown as RelationsElement, undefined, () => 0, 'memory', undefined, undefined, { available: true, change });
    const box = [...view.element.querySelectorAll('label')].find((l) => l.textContent?.includes('Links by meaning'))!.querySelector('input')!;
    const count = view.element.querySelector<HTMLInputElement>('input[type=number]')!;
    expect(box.checked).toBe(true);
    expect(count.value).toBe('2');
    expect(count.min).toBe('1');
    expect(count.max).toBe('10');
    view.setMeaning([
      ['C.md', 'D.md'],
      ['D.md', 'E.md'],
    ]);
    expect(el.overlays).toEqual([
      { from: 'C.md', to: 'D.md', kind: 'semantic' },
      { from: 'D.md', to: 'E.md', kind: 'semantic' },
    ]);
    expect(view.element.querySelector('.atlas-space-legend')!.textContent).toContain('Links by meaning (2)');
    count.value = '12';
    count.dispatchEvent(new Event('change'));
    expect(count.value).toBe('10');
    expect(meaningChoice('memory')).toEqual({ shown: true, count: 10 });
    expect(change).toHaveBeenCalledTimes(1);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(meaningChoice('memory')).toEqual({ shown: false, count: 10 });
    expect(change).toHaveBeenCalledTimes(2);
    // Off: the links by meaning are no longer drawn.
    expect(el.overlays).toEqual([]);
    expect(view.element.querySelector('.atlas-space-legend')!.textContent).not.toContain('Links by meaning');
  });

  it('is not forgotten while the meaning of the notes is off', () => {
    localStorage.setItem('pwo.atlas.links.memory', JSON.stringify({ meaning: true, meaningCount: 5 }));
    const view = linkDisplay(element(graph()) as unknown as RelationsElement, undefined, () => 0, 'memory', undefined, undefined, { available: false, change: vi.fn() });
    const colour = view.element.querySelector('select')!;
    colour.value = 'folder';
    colour.dispatchEvent(new Event('change'));
    expect(meaningChoice('memory')).toEqual({ shown: true, count: 5 });
  });
});

describe('EMBED-021 the closest notes, from the own index of meaning of the folder', () => {
  const source = {
    key: 'meaning-links-test',
    entries: async () => [noteEntry('A.md', ''), noteEntry('B.md', '')],
    text: async () => 'Text',
    links: async () => [],
    unresolved: async () => new Map(),
  };

  it('are none while the meaning of the notes is off', async () => {
    localStorage.clear();
    expect(await new FolderAtlas(source).closest(['A.md'], 3)).toBeNull();
  });

  it('are the notes close to each one as ATLAS-004 finds them, at most the number asked, itself left out', async () => {
    localStorage.clear();
    setMeaning(source.key, true);
    const atlas = new FolderAtlas(source);
    const asked: unknown[][] = [];
    const core = {
      modelInstalled: async () => true,
      loadModel: async () => true,
      update: async () => ({ embedded: 0, unchanged: 2 }),
      indexedIds: () => ['A.md', 'B.md'],
      remove: async () => undefined,
      related: (...args: unknown[]) => {
        asked.push(args);
        return args[0] === 'A.md' ? [{ id: 'A.md' }, { id: 'B.md' }, { id: 'C.md' }, { id: 'D.md' }] : [];
      },
    };
    atlas.core = (async () => core) as unknown as FolderAtlas['core'];
    expect(atlas.indexReady).toBe(false);
    const near = await atlas.closest(['A.md', 'B.md'], 2);
    expect(atlas.indexReady).toBe(true);
    expect(near).toEqual(new Map([['A.md', ['B.md', 'C.md']], ['B.md', []]]));
    expect(asked[0]).toEqual(['A.md', 3, { minCentile: RELATED_CENTILE }]);
    setMeaning(source.key, false);
  });
});
