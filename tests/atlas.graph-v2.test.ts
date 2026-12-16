import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PALETTES, type RelationsElement } from '@semanticatlas/core';
import { notesGraphData, type NotesGraph } from '../src/folder/graph';
import { linkDisplay } from '../src/folder/atlas/link-display';
import type { FolderAnalysis } from '../src/folder/atlas/service';

// ATLAS-036..ATLAS-039: the graph of the notes, v2 — the links by meaning in a colour of
// their own, pulling the notes together on request, a layout by meaning and group palettes.

function graph(): NotesGraph {
  return notesGraphData(['A.md', 'B.md', 'C.md'], [{ from: 'A.md', to: 'B.md' }], new Map());
}

/** An analysis of the three notes: two groups, placed by meaning (or by the links), A and C neighbours. */
function analysis(mode: 'meaning' | 'links' = 'meaning'): FolderAnalysis {
  const note = (x: number, y: number, cluster: number) => ({ x, y, cluster, centrality: 1 });
  return {
    result: {
      mode,
      notes: new Map([
        ['A.md', note(-1, 0, 0)],
        ['B.md', note(1, 0, 1)],
        ['C.md', note(-0.9, 0.1, 0)],
      ]),
      clusters: [
        { id: 0, name: 'Alpha', members: ['A.md', 'C.md'] },
        { id: 1, name: 'Beta', members: ['B.md'] },
      ],
      knn: { k: 1, neighbours: Uint32Array.of(2, 0, 0) },
      suggestions: { items: [] },
    },
    notes: ['A.md', 'B.md', 'C.md'].map((id) => ({ id, title: id, tags: [] })),
    edges: [],
  } as unknown as FolderAnalysis;
}

/** A stand-in for `<sa-relations>`: its data, styles, overlays and the v2 properties. */
function element() {
  const el = {
    // The groups of the analysis on the notes, as the atlas window gives them.
    data: { ...graph(), nodes: graph().nodes.map((n) => ({ ...n, group: n.id === 'B.md' ? 1 : 0 })) },
    overlays: [] as unknown[],
    styles: [] as { id: string; colour: string }[],
    semanticForce: 0,
    layout: 'force' as string,
    givenPositions: new Map<string, readonly [number, number]>(),
    palette: 'muted' as string,
    setNodeStyles: vi.fn((s: { id: string; colour: string }[]) => (el.styles = s)),
    setOverlays: vi.fn((o: unknown[]) => (el.overlays = o)),
  };
  return el;
}

const control = (root: HTMLElement, name: string): HTMLInputElement | HTMLSelectElement => {
  const label = [...root.querySelectorAll('label')].find((l) => l.textContent?.includes(name));
  const found = label?.querySelector('input, select') ?? root.querySelector(`[aria-label="${name}"]`);
  if (!found) throw new Error(`no control ${name}`);
  return found as HTMLInputElement | HTMLSelectElement;
};
const change = (c: HTMLInputElement | HTMLSelectElement, value?: string | boolean): void => {
  if (typeof value === 'boolean') (c as HTMLInputElement).checked = value;
  else if (value !== undefined) c.value = value;
  c.onchange?.(new Event('change'));
};

beforeEach(() => localStorage.clear());

describe('ATLAS-036 the links by meaning in a colour of their own', () => {
  it('are named in the legend, drawn as they are, for the semantic neighbours too', () => {
    const el = element();
    const view = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    change(control(view.element, 'Semantic neighbours'), true);
    const entry = [...view.element.querySelectorAll('li')].find((li) => li.textContent?.includes('Semantic neighbours'));
    expect(entry).toBeDefined();
    expect(entry!.querySelector('.atlas-swatch-meaning')).not.toBeNull();
    expect(el.overlays).toContainEqual({ from: 'A.md', to: 'C.md', kind: 'semantic' });
  });

  it('take a colour of their own in the light, dark and high-contrast themes', () => {
    const css = readFileSync('src/app/styles.css', 'utf8');
    expect(css).toMatch(/\.notes-graph \{[^}]*--sa-semantic: var\(--meaning\)/);
    expect(css.match(/--meaning: #[0-9a-f]{6};/gi)?.length).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/@media \(forced-colors: active\) \{[^@]*\.notes-graph \{[^}]*--sa-semantic: LinkText/);
    expect(css).toMatch(/\.atlas-swatch-meaning \{[^}]*border-top: 2px dotted var\(--meaning\)/);
  });
});

describe('ATLAS-037 the links by meaning pull the notes together on request', () => {
  it('is off by default, offered only while links by meaning are shown, with a strength from 0 to 1', () => {
    const el = element();
    const view = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    const pull = control(view.element, 'Pull together by meaning') as HTMLInputElement;
    const strength = control(view.element, 'Strength of the pull by meaning') as HTMLInputElement;
    expect(pull.checked).toBe(false);
    expect(pull.disabled).toBe(true);
    expect(el.semanticForce).toBe(0);
    change(control(view.element, 'Semantic neighbours'), true);
    expect(pull.disabled).toBe(false);
    expect(strength.disabled).toBe(true);
    expect([strength.min, strength.max, strength.value]).toEqual(['0', '1', '0.3']);
    change(pull, true);
    expect(el.semanticForce).toBe(0.3);
    expect(strength.disabled).toBe(false);
    change(strength, '0.7');
    expect(el.semanticForce).toBe(0.7);
    change(control(view.element, 'Semantic neighbours'), false);
    expect(el.semanticForce).toBe(0);
  });

  it('is kept per folder', () => {
    const first = linkDisplay(element() as unknown as RelationsElement, analysis(), () => 1, 'memory');
    change(control(first.element, 'Semantic neighbours'), true);
    change(control(first.element, 'Pull together by meaning'), true);
    change(control(first.element, 'Strength of the pull by meaning'), '0.5');
    const el = element();
    const again = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    again.draw();
    expect((control(again.element, 'Pull together by meaning') as HTMLInputElement).checked).toBe(true);
    expect(el.semanticForce).toBe(0.5);
    const other = element();
    linkDisplay(other as unknown as RelationsElement, analysis(), () => 1, 'other').draw();
    expect(other.semanticForce).toBe(0);
  });

  it('does not give the same links again when only the colours change, so the notes do not move', () => {
    const el = element();
    const view = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    change(control(view.element, 'Semantic neighbours'), true);
    const calls = el.setOverlays.mock.calls.length;
    change(control(view.element, 'Colour by'), 'folder');
    expect(el.setOverlays.mock.calls.length).toBe(calls);
  });
});

describe('ATLAS-038 the layout by meaning', () => {
  it('places the notes where the map puts them, offered only when they are placed by meaning, kept per folder', () => {
    const el = element();
    const view = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    view.draw();
    const layout = control(view.element, 'Layout') as HTMLSelectElement;
    expect(layout.value).toBe('links');
    expect(el.layout).toBe('force');
    expect([...el.givenPositions]).toEqual([
      ['A.md', [-1, 0]],
      ['B.md', [1, 0]],
      ['C.md', [-0.9, 0.1]],
    ]);
    change(layout, 'meaning');
    expect(el.layout).toBe('given');
    const again = element();
    linkDisplay(again as unknown as RelationsElement, analysis(), () => 1, 'memory').draw();
    expect(again.layout).toBe('given');
    change(layout, 'links');
    expect(el.layout).toBe('force');

    // By the links only (no model): the layout by meaning is not offered, even if chosen before.
    change(layout, 'meaning');
    const links = element();
    const byLinks = linkDisplay(links as unknown as RelationsElement, analysis('links'), () => 1, 'memory');
    byLinks.draw();
    const option = [...(control(byLinks.element, 'Layout') as HTMLSelectElement).options].find((o) => o.value === 'meaning')!;
    expect(option.disabled).toBe(true);
    expect(links.layout).toBe('force');
    const none = element();
    linkDisplay(none as unknown as RelationsElement, undefined, () => 1, 'memory').draw();
    expect(none.layout).toBe('force');
  });
});

describe('ATLAS-039 the palettes of the groups', () => {
  it('colour the groups with the palette chosen, remembered on this device for every folder', () => {
    const el = element();
    const view = linkDisplay(el as unknown as RelationsElement, analysis(), () => 1, 'memory');
    view.draw();
    const palette = control(view.element, 'Group colours') as HTMLSelectElement;
    expect(palette.value).toBe('muted');
    expect([...palette.options].map((o) => o.value)).toEqual(['muted', 'vibrant', 'okabe-ito']);
    expect(el.styles.find((s) => s.id === 'B.md')?.colour).toBe(PALETTES.muted[1]);
    change(palette, 'okabe-ito');
    expect(el.palette).toBe('okabe-ito');
    expect(el.styles.find((s) => s.id === 'B.md')?.colour).toBe(PALETTES['okabe-ito'][1]);
    const legend = [...view.element.querySelectorAll('li')].find((li) => li.textContent?.includes('Beta'));
    expect(legend).toBeDefined();
    expect(legend!.querySelector<HTMLElement>('.atlas-swatch')!.getAttribute('style')).toContain(PALETTES['okabe-ito'][1]);
    // By folder, the categories take the palette too.
    change(control(view.element, 'Colour by'), 'folder');
    expect(el.styles[0]?.colour).toBe(PALETTES['okabe-ito'][0]);
    const other = element();
    linkDisplay(other as unknown as RelationsElement, analysis(), () => 1, 'other').draw();
    expect(other.palette).toBe('okabe-ito');
  });
});
