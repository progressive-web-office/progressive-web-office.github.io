import { afterEach, describe, expect, it, vi } from 'vitest';
import { notesGraphData } from '../src/folder/graph';
import { atlasWindow } from '../src/folder/atlas/window';
import { setMeaning, type FolderAtlas } from '../src/folder/atlas/service';

// EMBED-021: the links by meaning drawn in the graph's window, and followed by the local graph.

vi.mock('@semanticatlas/pwo', async (original) => ({ ...(await original<typeof import('@semanticatlas/pwo')>()), define: () => undefined }));

type Overlay = { from: string; to: string; kind: string };
/** A stand-in for `<sa-relations>`: what the window gives it. */
class FakeRelations extends HTMLElement {
  data: { nodes: { id: string }[]; edges: { from: string; to: string; kind: string }[]; overlays?: Overlay[] } = { nodes: [], edges: [] };
  focusNote: string | null = null;
  depth = 1;
  overlays: Overlay[] = [];
  setOverlays(o: Overlay[]) {
    this.overlays = o;
  }
  setNodeStyles() {}
  getViewState() {
    return null;
  }
  setViewState() {}
  centerOn() {
    return false;
  }
}
if (!customElements.get('sa-relations')) customElements.define('sa-relations', FakeRelations);

/** A folder of four notes, A linking to B; by meaning, A is close to C, and C to D. */
function open(near: Map<string, string[]> | null) {
  const closest = vi.fn(async () => near);
  const atlas = {
    key: 'meaning-window',
    meaningOn: () => true,
    indexReady: true,
    core: async () => ({ relations: async () => ({}) }),
    analyze: async () => Promise.reject(new Error('no analysis here')),
    closest,
    dispose() {},
  } as unknown as FolderAtlas;
  const relations = notesGraphData(['A.md', 'B.md', 'C.md', 'D.md'], [{ from: 'A.md', to: 'B.md' }], new Map());
  void atlasWindow(document.body, atlas, { relations, linkCount: () => 0, current: 'A.md' });
  const element = async (): Promise<FakeRelations> => {
    await vi.waitFor(() => expect(document.querySelector('sa-relations')).not.toBeNull());
    return document.querySelector('sa-relations') as FakeRelations;
  };
  return { closest, element };
}

describe('EMBED-021 the links by meaning in the window of the graph', () => {
  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  it('are found with the number of notes chosen and drawn dashed, apart from the written links', async () => {
    setMeaning('meaning-window', true);
    localStorage.setItem('pwo.atlas.links.meaning-window', JSON.stringify({ meaning: true, meaningCount: 2 }));
    const { closest, element } = open(new Map([['A.md', ['C.md', 'B.md']], ['C.md', ['D.md']]]));
    const el = await element();
    await vi.waitFor(() => expect(el.overlays).toEqual([
      { from: 'A.md', to: 'C.md', kind: 'semantic' },
      { from: 'C.md', to: 'D.md', kind: 'semantic' },
    ]));
    expect(closest).toHaveBeenCalledWith(['A.md', 'B.md', 'C.md', 'D.md'], 2, expect.any(Function));
    expect(el.data.edges).toEqual([{ from: 'A.md', to: 'B.md', kind: 'link', count: 1 }]);
    expect(document.querySelector('.atlas-space-legend')!.textContent).toContain('Links by meaning (2)');
  });

  it('are followed by the graph around the open note', async () => {
    setMeaning('meaning-window', true);
    localStorage.setItem('pwo.atlas.links.meaning-window', JSON.stringify({ meaning: true }));
    const { element } = open(new Map([['A.md', ['C.md']], ['C.md', ['D.md']]]));
    const el = await element();
    await vi.waitFor(() => expect(el.overlays).toHaveLength(2));
    const around = document.querySelector<HTMLInputElement>('.notes-graph-focus input[type=checkbox]')!;
    around.checked = true;
    around.dispatchEvent(new Event('change'));
    // One link away: B written, C by meaning; PWO picks the notes, the view has no focus of its own.
    expect(el.data.nodes.map((n) => n.id)).toEqual(['A.md', 'B.md', 'C.md']);
    expect(el.focusNote).toBeNull();
    const depth = document.querySelector<HTMLInputElement>('.notes-graph-focus input[type=number]')!;
    depth.value = '2';
    depth.dispatchEvent(new Event('input'));
    expect(el.data.nodes.map((n) => n.id)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);
    around.checked = false;
    around.dispatchEvent(new Event('change'));
    expect(el.data.nodes).toHaveLength(4);
    expect(el.focusNote).toBeNull();
  });

  it('say when there is no index of meaning, and leave the local graph to the written links', async () => {
    setMeaning('meaning-window', true);
    localStorage.setItem('pwo.atlas.links.meaning-window', JSON.stringify({ meaning: true }));
    const { element } = open(null);
    const el = await element();
    await vi.waitFor(() => expect(document.querySelector('.atlas-meaning-status')!.textContent).toBe('No index of meaning: the model is not on this device.'));
    expect(el.overlays).toEqual([]);
    const around = document.querySelector<HTMLInputElement>('.notes-graph-focus input[type=checkbox]')!;
    around.checked = true;
    around.dispatchEvent(new Event('change'));
    expect(el.focusNote).toBe('A.md');
    expect(el.data.nodes).toHaveLength(4);
  });
});
