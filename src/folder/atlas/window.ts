/**
 * The atlas of a folder in a window: the graph of the links (FOLDER-034,
 * FOLDER-035), the map by meaning (ATLAS-005), the explorer (ATLAS-006), the
 * space (ATLAS-007) and the structure report (ATLAS-008) — drawn by the
 * semantic-atlas elements, each with its accessible list (ATLAS-009). By
 * meaning when it is on and the model is there, by the links otherwise
 * (ATLAS-002).
 */
import type { AnalysisResult, ExplorerData, ExplorerEdgeKind, ExplorerElement, MapElement, RelationsData, SpaceElement, StructureReport } from '@semanticatlas/pwo';
import { busyText, button, h } from '../../app/dom';
import { t, type MessageKey } from '../../i18n';
import { noteName } from '../vault';
import { variableOf, type ColourBy } from './input';
import { turnOnMeaning } from './model';
import { setMeaning, type FolderAnalysis, type FolderAtlas } from './service';

/** What the user picked: a note to open, or a note to create (a link to a note not written yet). */
export type AtlasPick = { open: string } | { create: string };

export interface AtlasWindowOptions {
  /** FOLDER-035: the open note, around which the graph can be shown. */
  current?: string;
  relations: RelationsData;
  /** Number of links of a note (for the size of its point). */
  linkCount(id: string): number;
}

type Tab = 'relations' | 'map' | 'explorer' | 'space' | 'structure';
const TABS: Tab[] = ['relations', 'map', 'explorer', 'space', 'structure'];

let defined: Promise<void> | undefined;
/** The elements, defined once. */
const defineElements = (): Promise<void> => (defined ??= import('@semanticatlas/pwo').then(({ define }) => define()));

const relationsLabels = () => ({
  list: t('folder.graphList'),
  note: t('folder.graphNote'),
  outgoing: t('folder.graphOutgoing'),
  incoming: t('folder.graphIncoming'),
  canvas: t('folder.graphCanvas'),
  summary: (notes: number, links: number, unresolved: number) => t('folder.graphSummary', { notes, links, unresolved }),
  selected: (label: string) => t('folder.graphSelected', { name: label }),
  unresolvedNote: t('folder.graphNotWritten'),
});
const shown = (n: number, total: number): string => t('atlas.shown', { n, total });
const selected = (label: string): string => t('folder.graphSelected', { name: label });

export function atlasWindow(host: HTMLElement, atlas: FolderAtlas, opts: AtlasWindowOptions): Promise<AtlasPick | null> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog notes-graph-dialog atlas-dialog', 'aria-labelledby': 'notes-graph-title' });
    const finish = (pick: AtlasPick | null): void => {
      dialog.close();
      dialog.remove();
      resolve(pick);
    };
    const onOpen = (e: Event): void => {
      const d = (e as CustomEvent<{ id: string; ghost?: boolean; unresolved?: boolean }>).detail;
      if (d?.id) finish(d.ghost || d.unresolved ? { create: d.id } : { open: d.id });
    };
    dialog.addEventListener('sa-open', onOpen);

    // ATLAS-001: the meaning of the notes, on or off, for this folder.
    const meaning = h('p', { class: 'atlas-meaning' });
    const renderMeaning = (): void => {
      const on = atlas.meaningOn();
      meaning.replaceChildren(
        h('span', {}, t(on ? 'atlas.meaningOn' : 'atlas.meaningOff')),
        ' ',
        on
          ? button(t('atlas.turnOff'), () => {
              setMeaning(atlas.key, false);
              analysis = undefined;
              renderMeaning();
              void show(tab);
            })
          : button(t('atlas.turnOn'), async () => {
              if (!(await turnOnMeaning(dialog, atlas))) return;
              analysis = undefined;
              renderMeaning();
              void show(tab);
            }),
      );
    };

    const panel = h('div', { class: 'notes-graph atlas-panel' });
    const tablist = h('div', { role: 'tablist', class: 'atlas-tabs', 'aria-label': t('atlas.views') });
    const tabButtons = new Map<Tab, HTMLButtonElement>();
    for (const k of TABS) {
      const b = h('button', { type: 'button', role: 'tab', id: `atlas-tab-${k}`, 'aria-controls': 'atlas-panel', 'aria-selected': 'false' }, t(`atlas.tab.${k}` as MessageKey));
      b.addEventListener('click', () => void show(k));
      b.addEventListener('keydown', (e) => {
        const i = TABS.indexOf(k);
        const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length] : undefined;
        if (next) {
          e.preventDefault();
          void show(next);
          tabButtons.get(next)?.focus();
        }
      });
      tabButtons.set(k, b);
      tablist.append(b);
    }
    panel.id = 'atlas-panel';
    panel.setAttribute('role', 'tabpanel');

    let tab: Tab = 'relations';
    let analysis: Promise<FolderAnalysis> | undefined;
    const analyze = (): Promise<FolderAnalysis> => {
      analysis ??= atlas.analyze((done, total) => {
        const p = panel.querySelector('.atlas-busy');
        if (p) p.textContent = t('atlas.indexing', { done, total });
      });
      analysis.catch(() => (analysis = undefined));
      return analysis;
    };
    const busy = (key: MessageKey): HTMLElement => h('p', { class: 'hint atlas-busy' }, ...busyText(t(key)));
    const failed = (): HTMLElement => h('p', { class: 'hint' }, t('code.dagFailed'));
    const modeNote = (a: AnalysisResult): HTMLElement => h('p', { class: 'hint atlas-mode' }, t(a.mode === 'meaning' ? 'atlas.byMeaning' : 'atlas.byLinks'));

    async function show(k: Tab): Promise<void> {
      tab = k;
      for (const [key, b] of tabButtons) {
        b.setAttribute('aria-selected', String(key === k));
        b.tabIndex = key === k ? 0 : -1;
      }
      panel.setAttribute('aria-labelledby', `atlas-tab-${k}`);
      try {
        await defineElements();
        if (k === 'relations') return relations();
        if (k === 'structure') return void (await structure());
        panel.replaceChildren(busy('atlas.analysing'));
        const a = await analyze();
        if (tab !== k || !dialog.isConnected) return;
        if (k === 'map') mapView(a);
        else if (k === 'explorer') explorer(a);
        else await space(a);
      } catch {
        if (tab === k) panel.replaceChildren(failed());
      }
    }

    // FOLDER-034, FOLDER-035: the graph of the links, around the open note on request.
    async function relations(): Promise<void> {
      if (!opts.relations.nodes.length) return void panel.replaceChildren(h('p', { class: 'hint' }, t('folder.noNotes')));
      panel.replaceChildren(busy('folder.graphDrawing'));
      const engine = await (await atlas.core()).relations();
      if (tab !== 'relations') return;
      const el = document.createElement('sa-relations') as HTMLElement & { atlas: unknown; data: RelationsData; labels: object; focusNote: string | null; depth: number; showUnresolved: boolean };
      el.className = 'atlas-view';
      el.showUnresolved = true;
      el.labels = relationsLabels();
      el.atlas = engine;
      el.data = opts.relations;
      const current = opts.current && opts.relations.nodes.some((n) => n.id === opts.current) ? opts.current : undefined;
      const around = h('input', { type: 'checkbox' });
      const depth = h('input', { type: 'number', min: '1', max: '9', value: '1', disabled: '', 'aria-label': t('folder.graphDepth') });
      const focus = (): void => {
        depth.disabled = !around.checked;
        el.focusNote = around.checked && current ? current : null;
        el.depth = Math.max(1, Math.min(9, Number(depth.value) || 1));
      };
      around.addEventListener('change', focus);
      depth.addEventListener('input', focus);
      panel.replaceChildren(...(current ? [h('p', { class: 'notes-graph-focus' }, h('label', {}, around, ` ${t('folder.graphAround', { name: noteName(current) })}`), ' ', h('label', {}, `${t('folder.graphDepth')} `, depth))] : []), el);
      focus();
    }

    // ATLAS-005: the notes placed by meaning, coloured by group, each group named.
    function mapView(a: FolderAnalysis): void {
      const el = document.createElement('sa-map') as MapElement;
      el.className = 'atlas-view';
      el.labels = { table: t('atlas.mapTable'), legend: t('atlas.legend'), canvas: t('atlas.mapCanvas'), unstable: t('atlas.unstable'), shown, selected };
      el.data = {
        points: a.notes.filter((n) => a.result.notes.has(n.id)).map((n) => {
          const r = a.result.notes.get(n.id)!;
          return { id: n.id, label: n.title, group: r.cluster, x: r.x, y: r.y, size: r.centrality };
        }),
        groups: a.result.clusters.map((c) => ({ id: c.id, name: c.name, stability: c.stability })),
      } as MapElement['data'];
      panel.replaceChildren(modeNote(a.result), el);
    }

    // ATLAS-006: colour and size by a variable, the kinds of links, a card of the selected note.
    function explorer(a: FolderAnalysis): void {
      const notes = a.notes.filter((n) => a.result.notes.has(n.id));
      const index = new Map(notes.map((n, i) => [n.id, i]));
      const group = (id: string): string | undefined => {
        const c = a.result.notes.get(id)?.cluster;
        return a.result.clusters.find((x) => x.id === c)?.name;
      };
      const colourBy = h('select', { 'aria-label': t('atlas.colourBy') }, ...(['group', 'folder', 'tag', 'modified', 'links'] as ColourBy[]).map((v) => h('option', { value: v }, t(`atlas.by.${v}` as MessageKey))));
      const kinds = new Map<ExplorerEdgeKind, HTMLInputElement>((['link', 'suggested'] as ExplorerEdgeKind[]).map((k) => [k, h('input', { type: 'checkbox', checked: true })]));
      const card = h('aside', { class: 'atlas-card', 'aria-live': 'polite', hidden: true });
      const el = document.createElement('sa-explorer') as ExplorerElement;
      el.className = 'atlas-view';
      el.labels = { canvas: t('atlas.explorerCanvas'), legend: t('atlas.legend'), shown, selected };
      const draw = async (): Promise<void> => {
        const { categoricalColours, numericColours, sizes } = await import('@semanticatlas/pwo');
        const by = colourBy.value as ColourBy;
        const values = variableOf(notes, by, group, opts.linkCount);
        let colours: string[];
        let legend: ExplorerData['legend'];
        if (by === 'modified' || by === 'links') {
          const enc = numericColours(values as number[]);
          colours = enc.colours;
          const nums = (values as number[]).filter((v) => Number.isFinite(v));
          const fmt = (v: number): string => (by === 'modified' ? new Date(v).toLocaleDateString() : String(v));
          legend = { type: 'scale', colours: [...new Set(enc.colours)], minLabel: nums.length ? fmt(Math.min(...nums)) : '', maxLabel: nums.length ? fmt(Math.max(...nums)) : '', missing: { label: t('atlas.missing'), colour: '#9a9a9a' } };
        } else {
          const enc = categoricalColours(values as (string | null)[], { otherLabel: t('atlas.other'), missingLabel: t('atlas.missing') });
          colours = enc.colours;
          legend = { type: 'categories', entries: enc.legend };
        }
        const size = sizes(notes.map((n) => opts.linkCount(n.id)));
        const edges: ExplorerData['edges'] = [];
        for (const e of a.edges) {
          const x = index.get(e.from);
          const y = index.get(e.to);
          if (e.kind === 'link' && x !== undefined && y !== undefined) edges.push({ a: x, b: y, kind: 'link' });
        }
        for (const s of a.result.suggestions.items) {
          const x = index.get(s.a);
          const y = index.get(s.b);
          if (x !== undefined && y !== undefined) edges.push({ a: x, b: y, kind: 'suggested' });
        }
        el.data = { nodes: notes.map((n, i) => ({ id: n.id, label: n.title, x: a.result.notes.get(n.id)!.x, y: a.result.notes.get(n.id)!.y, colour: colours[i]!, size: size[i]! })), edges, legend };
        el.edgeKinds = [...kinds].filter(([, box]) => box.checked).map(([k]) => k);
      };
      colourBy.addEventListener('change', () => void draw());
      for (const box of kinds.values()) box.addEventListener('change', () => (el.edgeKinds = [...kinds].filter(([, b]) => b.checked).map(([k]) => k)));
      el.addEventListener('sa-select', (e) => {
        const id = (e as CustomEvent<{ id: string | null }>).detail?.id;
        const n = id ? notes.find((x) => x.id === id) : undefined;
        card.hidden = !n;
        if (!n) return;
        const suggested = a.result.suggestions.items.filter((s) => s.a === n.id || s.b === n.id).map((s) => (s.a === n.id ? s.b : s.a));
        card.replaceChildren(
          h('h3', {}, n.title),
          h('p', { class: 'hint' }, [n.folder || '/', ...n.tags.map((x) => `#${x}`), group(n.id) ?? ''].filter(Boolean).join(' · ')),
          button(t('atlas.open'), () => finish({ open: n.id }), { className: 'primary' }),
          ...(suggested.length ? [h('h4', {}, t('atlas.suggested')), h('ul', { role: 'list' }, ...suggested.slice(0, 6).map((id) => h('li', {}, button(noteName(id), () => finish({ open: id }), { className: 'link' }))))] : []),
        );
      });
      const controls = h('div', { class: 'atlas-controls' }, h('label', {}, `${t('atlas.colourBy')} `, colourBy), ...[...kinds].map(([k, box]) => h('label', { class: 'check' }, box, ` ${t(`atlas.edge.${k}` as MessageKey)}`)));
      panel.replaceChildren(modeNote(a.result), controls, h('div', { class: 'atlas-explorer' }, el, card));
      void draw();
    }

    // ATLAS-007: the notes in three dimensions, by meaning; without WebGL 2, the explorer.
    async function space(a: FolderAnalysis): Promise<void> {
      const { supportsSpace } = await import('@semanticatlas/pwo');
      const toExplorer = button(t('atlas.tab.explorer'), () => void show('explorer'));
      if (!supportsSpace()) return void panel.replaceChildren(h('p', { class: 'hint' }, t('atlas.noWebgl')), toExplorer);
      panel.replaceChildren(busy('atlas.analysing'));
      const p = await atlas.project3d().catch(() => undefined);
      if (tab !== 'space') return;
      if (!p) return void panel.replaceChildren(h('p', { class: 'hint' }, t('atlas.spaceNeedsMeaning')), toExplorer);
      const { categoricalColours } = await import('@semanticatlas/pwo');
      const groups = p.ids.map((id) => String(a.result.notes.get(id)?.cluster ?? ''));
      const { colours } = categoricalColours(groups);
      const index = new Map(p.ids.map((id, i) => [id, i]));
      const edges = a.edges.flatMap((e) => (e.kind === 'link' && index.has(e.from) && index.has(e.to) ? [{ a: index.get(e.from)!, b: index.get(e.to)!, kind: 'link' as const }] : []));
      const el = document.createElement('sa-space') as SpaceElement;
      el.className = 'atlas-view';
      el.labels = { canvas: t('atlas.spaceCanvas'), noWebgl: t('atlas.noWebgl'), shown, selected, fallbackList: t('atlas.mapTable'), otherNotes: t('atlas.other') };
      el.data = { nodes: p.ids.map((id, i) => ({ id, label: noteName(id), x: p.x[i]!, y: p.y[i]!, z: p.z[i]!, colour: colours[i]!, size: 0.5 })), edges } as unknown as SpaceElement['data'];
      panel.replaceChildren(h('p', { class: 'hint' }, t('atlas.spaceHint')), el);
    }

    // ATLAS-008: how the notes are organised, against how they group by meaning.
    async function structure(): Promise<void> {
      panel.replaceChildren(busy('atlas.analysing'));
      const a = await analyze();
      const report: StructureReport = await atlas.structure(a);
      if (tab !== 'structure') return;
      const groupName = (id: number): string => a.result.clusters.find((c) => c.id === id)?.name ?? `#${id}`;
      const list = (title: string, items: HTMLElement[]): HTMLElement[] => [h('h3', {}, title), items.length ? h('ul', { role: 'list', class: 'atlas-report' }, ...items) : h('p', { class: 'hint' }, t('atlas.none'))];
      panel.replaceChildren(
        modeNote(a.result),
        ...list(
          t('atlas.misplaced'),
          report.misplaced.map((m) => h('li', {}, button(noteName(m.id), () => finish({ open: m.id }), { className: 'link' }), ' ', t('atlas.misplacedWhy', { folder: m.folder || '/', other: m.neighbourFolder || '/', share: Math.round(m.share * 100) }))),
        ),
        ...list(t('atlas.scattered'), report.scatteredFolders.map((f) => h('li', {}, t('atlas.scatteredWhy', { folder: f.folder || '/', size: f.size, groups: f.clusters.map((c) => `${groupName(c.cluster)} (${c.count})`).join(', ') })))),
        ...list(t('atlas.unlinkedGroups'), report.clustersWithoutLinks.map((c) => h('li', {}, t('atlas.unlinkedWhy', { group: groupName(c.cluster), size: c.size })))),
      );
    }

    dialog.append(
      h('h2', { id: 'notes-graph-title' }, t('folder.graph')),
      h('p', { class: 'hint' }, t('folder.graphHint')),
      meaning,
      tablist,
      panel,
      h('div', { class: 'dialog-actions' }, button(t('common.close'), () => finish(null))),
    );
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null);
    });
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    renderMeaning();
    void show('relations');
  });
}
