/**
 * The atlas of a folder in a window: the graph of the links (FOLDER-034,
 * FOLDER-035), the map by meaning (ATLAS-005), the explorer (ATLAS-006), the
 * space (ATLAS-007) and the structure report (ATLAS-008) — drawn by the
 * semantic-atlas elements, each with its accessible list (ATLAS-009). By
 * meaning when it is on and the model is there, by the links otherwise
 * (ATLAS-002).
 */
import {colourOf, supportsSpace, type ViewState} from '@semanticatlas/pwo';
import { discovery, statistics, timeline } from './extras';
import { filesShown, linkDisplay, meaningChoice } from './link-display';
import { isFileNode, localNodes, withMeaning, type NotesGraph } from '../graph';
import type { RelationsElement } from '@semanticatlas/core';
import { layoutControls } from './layout';
import { submapControls, submapNotes } from './submap';
import { previewChange, type ReviewHost } from './review';
import { withSuggestedLink } from './property-link';
import { researchPanel } from './research';
import { focusMap, groupEncoding } from './focus';
import type { AnalysisResult, ExplorerData, ExplorerEdgeKind, ExplorerElement, MapElement, RelationsData, SpaceElement, StructureReport } from '@semanticatlas/pwo';
import { busyText, button, h } from '../../app/dom';
import { t, type MessageKey } from '../../i18n';
import { noteName as defaultName } from '../vault';
import { appearanceControls } from './encoding';
import { driftRoute, visitControls, type Visit } from './drift';
import { groupOverview } from './overview';
import { turnOnMeaning } from './model';
import { readAtlasPreferences, saveAtlasPreferences, type AtlasTab } from './preferences';
import { setMeaning, type FolderAnalysis, type FolderAtlas } from './service';

/** What the user picked: a note to open, a note to create (a link to a note not written yet), or a choice of the caller's controls. */
export type AtlasPick = { open: string } | { create: string } | { other: string };

export interface AtlasWindowOptions {
  /** FOLDER-035: the open note, around which the graph can be shown. */
  current?: string;
  review?: ReviewHost;
  tags?(id: string): readonly string[];
  relations: RelationsData;
  /**
   * EMBED-019: the graph with the inserted files too, drawn when the user
   * shows them (off by default, kept per folder); without it, no such choice.
   */
  withFiles?(): Promise<RelationsData>;
  /** Number of links of a note (for the size of its point). */
  linkCount(id: string): number;
  /** ATLAS-026: the title and hint of the window, the name of an item, and the views offered (documents rather than notes). */
  title?: string;
  hint?: string;
  label?(id: string): string;
  tabs?: readonly Tab[];
  /** Controls of the caller, above the views; `pick` closes the window with their choice. */
  controls?(pick: (pick: AtlasPick) => void): HTMLElement;
  /** ATLAS-034: open on the explorer, this item centred and selected. */
  select?: string;
  /** ATLAS-028: more about the selected item, under its card in the explorer. */
  card?(id: string, select: (id: string) => void): Promise<HTMLElement | null>;
}

type Tab = AtlasTab;
const ALL_TABS: Tab[] = ['relations', 'map', 'explorer', 'space', 'structure', 'timeline', 'discover', 'statistics', 'research'];

type Stateful = HTMLElement & Pick<MapElement, 'getViewState' | 'setViewState' | 'centerOn'>;
const cameras = new WeakMap<FolderAtlas, Map<string, ViewState>>();
type Submap = { ids: string[]; label: string; visit: Visit; view?: ViewState };
const submaps = new WeakMap<FolderAtlas, Submap>();
const visits = new WeakMap<FolderAtlas, Visit>();
/** EMBED-021: the local graph asked around a note, and its depth, kept while the window is closed (the view cannot keep it when it follows the links by meaning). */
const locals = new WeakMap<FolderAtlas, { focus: string | null; depth: number }>();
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
  const noteName = opts.label ?? defaultName;
  const TABS = opts.tabs ?? ALL_TABS;
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog notes-graph-dialog atlas-dialog', 'aria-labelledby': 'notes-graph-title' });
    let leaveView: (() => void) | undefined;
    const states = cameras.get(atlas) ?? new Map<string, ViewState>();
    cameras.set(atlas, states);
    function remember() {
      const el = dialog.querySelector<Stateful>('.atlas-view:not([hidden])');
      const state = el?.getViewState();
      if (!state) return;
      const subset = tab === 'explorer' && submaps.get(atlas);
      if (subset) subset.view = state;
      else states.set(tab + state.kind, state);
    }
    let carrySelection: string | null = opts.select ?? null;
    function restore(el: Stateful) {
      const subset = tab === 'explorer' && submaps.get(atlas);
      const state = subset ? subset.view : states.get(tab + el.localName.slice(3));
      if (state) el.setViewState(state);
      const transfer = carrySelection;
      carrySelection = null;
      if (transfer && transfer !== state?.selected && el.centerOn(transfer,{animate:false}))
        return el.getViewState();
      return state;
    }
    const finish = (pick: AtlasPick | null): void => {
      remember();
      leaveView?.();
      dialog.close();
      dialog.remove();
      resolve(pick);
    };
    // EMBED-021: the local graph drawn by PWO, following the links by meaning too.
    let localByMeaning = false;
    const onOpen = (e: Event): void => {
      const d = (e as CustomEvent<{ id: string; ghost?: boolean; unresolved?: boolean }>).detail;
      const relations = dialog.querySelector<RelationsElement>('sa-relations');
      if (d?.id && tab === 'relations' && relations && (relations.focusNote === d.id || localByMeaning) && d.id === opts.current) {
        const scope = panel.querySelector<HTMLInputElement>('.notes-graph-focus input[type=checkbox]');
        if (scope) { scope.checked = false; scope.dispatchEvent(new Event('change')); }
        relations.centerOn(d.id,{animate:false});
        return;
      }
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
              atlas.dispose();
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
      if (on) meaning.append(button(t('atlas.indexModel'), async () => {
        if (await turnOnMeaning(dialog, atlas, true)) { analysis = undefined; void show(tab); }
      }));
    };

    const panel = h('div', { class: 'notes-graph atlas-panel' });
    const tablist = h('div', { role: 'tablist', class: 'atlas-tabs', 'aria-label': t('atlas.views') });
    const tabButtons = new Map<Tab, HTMLButtonElement>();
    // ATLAS-032: the space is the explorer in three dimensions: no tab of its own.
    const SHOWN = TABS.filter((k) => k !== 'space');
    for (const k of SHOWN) {
      const b = h('button', { type: 'button', role: 'tab', id: `atlas-tab-${k}`, 'aria-controls': 'atlas-panel', 'aria-selected': 'false' }, t(`atlas.tab.${k}` as MessageKey));
      b.addEventListener('click', () => void show(k));
      b.addEventListener('keydown', (e) => {
        const i = SHOWN.indexOf(k);
        const next = e.key === 'ArrowRight' ? SHOWN[(i + 1) % SHOWN.length] : e.key === 'ArrowLeft' ? SHOWN[(i + SHOWN.length - 1) % SHOWN.length] : undefined;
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

    const preferences = readAtlasPreferences(atlas.key);
    let tab: Tab = opts.select && TABS.includes('explorer') ? 'explorer' : TABS.includes(preferences.tab) ? preferences.tab : TABS[0]!;
    const savePreferences = (): void => saveAtlasPreferences(atlas.key, preferences);
    let analysis: Promise<FolderAnalysis> | undefined;
    const analyze = (): Promise<FolderAnalysis> => {
      analysis ??= atlas.analyze((done, total) => {
        const p = panel.querySelector('.atlas-busy');
        if (p) p.textContent = t('atlas.indexing', { done, total });
      }, preferences.resolution);
      const pending = analysis;
      pending.catch(() => { if (analysis === pending) analysis = undefined; });
      return analysis;
    };
    /** ATLAS-032: the explorer in two or three dimensions; the selection follows, each keeps its framing. */
    const dimensions = (now: 'explorer' | 'space'): HTMLElement => {
      const choice = (k: 'explorer' | 'space', label: MessageKey): HTMLButtonElement => {
        const b = button(t(label), () => void (k !== tab && show(k)), { pressed: k === now, className: 'atlas-dim' });
        if (k === 'space' && !supportsSpace()) {
          b.disabled = true;
          b.title = t('atlas.noWebgl');
        }
        return b;
      };
      return h('div', { class: 'atlas-dims', role: 'group', 'aria-label': t('atlas.dims') }, choice('explorer', 'atlas.dim2'), choice('space', 'atlas.dim3'));
    };
    const busy = (key: MessageKey): HTMLElement => h('p', { class: 'hint atlas-busy' }, ...busyText(t(key)));
    const failed = (): HTMLElement => h('p', { class: 'hint' }, t('atlas.drawFailed'));
    const modeNote = (a: AnalysisResult): HTMLElement => h('p', { class: 'hint atlas-mode' }, t(a.mode === 'meaning' ? 'atlas.byMeaning' : 'atlas.byLinks'));

    async function show(k: Tab): Promise<void> {
      const priorView = panel.querySelector<Stateful>('.atlas-view:not([hidden])');
      if (priorView && k !== tab) carrySelection = priorView.getViewState()?.selected ?? null;
      remember();
      leaveView?.();
      leaveView = undefined;
      tab = k;
      preferences.tab = k;
      savePreferences();
      const shownTab = k === 'space' ? 'explorer' : k;
      for (const [key, b] of tabButtons) {
        b.setAttribute('aria-selected', String(key === shownTab));
        b.tabIndex = key === shownTab ? 0 : -1;
      }
      panel.replaceChildren(busy('atlas.analysing'));
      panel.setAttribute('aria-labelledby', `atlas-tab-${shownTab}`);
      try {
        await defineElements();
        if (tab !== k || !dialog.isConnected) return;
        if (k === 'relations') return void (await relations());
        if (k === 'statistics') {
          const view = await statistics(atlas);
          if (tab === k && dialog.isConnected) panel.replaceChildren(view);
          return;
        }
        if (k === 'research') {
          const controller = new AbortController();
          leaveView = () => controller.abort();
          const view = await researchPanel(atlas, controller.signal, id => finish({ open:id }), opts.review);
          if (tab === k && dialog.isConnected) panel.replaceChildren(view);
          return;
        }
        if (k === 'structure') return void (await structure());
        panel.replaceChildren(busy('atlas.analysing'));
        const a = await analyze();
        if (tab !== k || !dialog.isConnected) return;
        if (k === 'timeline') panel.replaceChildren(timeline(a, id => finish({open:id})));
        else if (k === 'discover') panel.replaceChildren(discovery(a, opts.current, id => finish({open:id})));
        else if (k === 'map') mapView(a);
        else if (k === 'explorer') explorer(a);
        else await space(a);
      } catch {
        if (tab === k) panel.replaceChildren(failed());
      }
    }

    // FOLDER-034, FOLDER-035: the graph of the links, around the open note on request.
    let drawing = 0;
    async function relations(): Promise<void> {
      if (!opts.relations.nodes.length) return void panel.replaceChildren(h('p', { class: 'hint' }, t('folder.noNotes')));
      // EMBED-019: drawn again when the files are shown or hidden; only the last drawing is kept.
      const run = ++drawing;
      panel.replaceChildren(busy('folder.graphDrawing'));
      // EMBED-019: with the inserted files when the user shows them.
      const withFiles = opts.withFiles && filesShown(atlas.key) ? opts.withFiles().catch(() => opts.relations) : opts.relations;
      const [engine, a, data] = await Promise.all([(await atlas.core()).relations(), atlas.meaningOn() ? analyze().catch(() => undefined) : undefined, withFiles]);
      if (tab !== 'relations' || !dialog.isConnected || run !== drawing) return;
      // A file counts the notes using it.
      const fileLinks = new Map<string, number>();
      for (const e of data.edges) if (e.kind === 'embed') fileLinks.set(e.to, (fileLinks.get(e.to) ?? 0) + 1);
      const linkCount = (id: string): number => fileLinks.get(id) ?? opts.linkCount(id);
      const el = document.createElement('sa-relations') as RelationsElement;
      el.className = 'atlas-view';
      el.showUnresolved = true;
      el.labels = relationsLabels();
      el.atlas = engine;
      const groups = a?.result.clusters ?? [];
      el.labels = { ...relationsLabels(), group: t('atlas.by.group'), semantic:t('atlas.semanticEdges'), suggested:t('atlas.edge.suggested'), colour:t('atlas.colourBy'), size:t('atlas.sizeBy') };
      el.data = { ...data, nodes: data.nodes.map(n => {
        const group = a?.result.notes.get(n.id)?.cluster;
        return group === undefined ? n : { ...n, group };
      }), groups };
      const full = el.data;
      // EMBED-021: the links by meaning, found from the folder's own index when the user asks for them.
      let graph: NotesGraph = data;
      let meaningRun = 0;
      const findMeaning = async (): Promise<void> => {
        const run = ++meaningRun;
        const choice = meaningChoice(atlas.key);
        if (!choice.shown || !atlas.meaningOn()) {
          graph = data;
          appearance.setMeaning([]);
          if (atlas.meaningOn()) appearance.meaningStatus('');
          return focus();
        }
        appearance.meaningStatus(t(atlas.indexReady ? 'folder.graphMeaningFinding' : 'folder.graphMeaningBuilding'));
        const notes = data.nodes.filter((n) => !isFileNode(n)).map((n) => n.id);
        const near = await atlas
          .closest(notes, choice.count, (done, total) => run === meaningRun && appearance.meaningStatus(t('folder.graphMeaningProgress', { done, total })))
          .catch(() => null);
        if (run !== meaningRun || !el.isConnected) return;
        graph = withMeaning(data, (id) => near?.get(id) ?? [], choice.count);
        appearance.meaningStatus(near ? '' : t('folder.graphMeaningNoIndex'));
        appearance.setMeaning((graph.meaning ?? []).map(([x, y]) => [data.nodes[x]!.id, data.nodes[y]!.id] as const));
        focus();
      };
      const appearance = linkDisplay(el, a, linkCount, atlas.key, opts.tags, opts.withFiles ? { change: () => { remember(); void relations(); } } : undefined, { available: atlas.meaningOn(), change: () => void findMeaning() });
      const saved = states.get('relationsrelations');
      const kept = locals.get(atlas);
      const anchor = saved?.focus && data.nodes.some(n => n.id === saved.focus) ? saved.focus : opts.current;
      const current = anchor && data.nodes.some(n => n.id === anchor) ? anchor : undefined;
      const around = h('input', { type: 'checkbox' });
      const depth = h('input', { type: 'number', min: '1', max: '9', value: '1', disabled: '', 'aria-label': t('folder.graphDepth') });
      // The notes drawn by PWO for the local graph by meaning, or '' for every note.
      let drawn = '';
      const focus = (): void => {
        depth.disabled = !around.checked;
        const d = Math.max(1, Math.min(9, Number(depth.value) || 1));
        const on = around.checked && current ? current : null;
        locals.set(atlas, { focus: on, depth: d });
        // EMBED-021: around a note, the links by meaning are followed too, so PWO picks the notes itself.
        localByMeaning = !!on && !!graph.meaning?.length;
        const shown = on && localByMeaning ? localNodes(graph, on, d) : undefined;
        const key = shown ? [...shown].sort().join('\n') : '';
        if (key !== drawn) {
          drawn = key;
          el.data = shown ? { ...full, nodes: full.nodes.filter((n) => shown.has(n.id)), edges: full.edges.filter((e) => shown.has(e.from) && (shown.has(e.to) || e.kind === 'unresolved')) } : full;
          appearance.draw();
        }
        const centre = localByMeaning ? null : on;
        if (el.focusNote !== centre) el.focusNote = centre;
        if (el.depth !== d) el.depth = d;
      };
      around.checked = kept ? !!current && kept.focus === current : !!saved?.focus && saved.focus === current;
      depth.value = String(kept?.depth ?? saved?.depth ?? 1);
      around.addEventListener('change', focus);
      depth.addEventListener('input', focus);
      panel.replaceChildren(...(current ? [h('p', { class: 'notes-graph-focus' }, h('label', {}, around, ` ${t('folder.graphAround', { name: noteName(current) })}`), ' ', h('label', {}, `${t('folder.graphDepth')} `, depth))] : []), appearance.element, el);
      appearance.draw();
      focus();
      restore(el);
      // The state restored keeps the focus of the view; PWO's own local graph has none.
      focus();
      void findMeaning();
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
      restore(el);
      if (atlas.meaningOn()) focusMap(panel, el, a, atlas, restore, remember, (id) => finish({ open: id }));
    }

    // ATLAS-006: colour and size by a variable, the kinds of links, a card of the selected note.
    function explorer(a: FolderAnalysis): void {
      const subset = submaps.get(atlas);
      const notes = (subset ? submapNotes(a.notes, subset.ids) : a.notes).filter(n => a.result.notes.has(n.id));
      const index = new Map(notes.map((n, i) => [n.id, i]));
      const group = (id: string): string | undefined => {
        const c = a.result.notes.get(id)?.cluster;
        return a.result.clusters.find((x) => x.id === c)?.name;
      };
      const filter = h('input',{type:'search',placeholder:t('atlas.titleFilter'),'aria-label':t('atlas.titleFilter')});
      filter.oninput = () => {el.filter = filter.value;};
      const kinds = new Map<ExplorerEdgeKind, HTMLInputElement>((['link', 'suggested'] as ExplorerEdgeKind[]).map((k) => [k, h('input', { type: 'checkbox', checked: k === 'link' ? preferences.links : preferences.suggested })]));
      const card = h('aside', { class: 'atlas-card', 'aria-live': 'polite', hidden: true });
      const el = document.createElement('sa-explorer') as ExplorerElement;
      el.className = 'atlas-view';
      el.labels = { canvas: t('atlas.explorerCanvas'), legend: t('atlas.legend'), shown, selected };
      let selectedId: string | null = null;
      const appearance = appearanceControls(notes, a, opts.linkCount, {colour:preferences.colourBy,size:preferences.sizeBy}, choice => {
        preferences.colourBy = choice.colour; preferences.sizeBy = choice.size; savePreferences();
        const view = el.getViewState(); draw(); layout.reapply(); if (view) el.setViewState(view);
      });
      const draw = (): void => {
        const {colours,legend,radii:size} = appearance.encoding();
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
      for (const box of kinds.values()) box.addEventListener('change', () => { preferences.links = kinds.get('link')!.checked; preferences.suggested = kinds.get('suggested')!.checked; savePreferences(); el.edgeKinds = [...kinds].filter(([, b]) => b.checked).map(([k]) => k); });
      function suggestedProperty(from: string, targets: string[]) {
        const host = opts.review;
        if (!host || !targets.length) return document.createDocumentFragment();
        const to = h('select', {'aria-label':t('atlas.suggested')}, ...targets.map(id => h('option',{value:id},id)));
        const key = h('input', {value:'related', 'aria-label':t('atlas.linkProperty')});
        const preview = h('div');
        const reset = () => preview.replaceChildren();
        key.oninput = to.onchange = reset;
        const propose = button(t('atlas.previewLink'), async () => {
          const field = key.value.trim(), target = to.value;
          try {
            const before = await host.read(from);
            if (!preview.isConnected || key.value.trim() !== field || to.value !== target) return;
            const content = withSuggestedLink(before, field, target, link => link === target || host.resolve?.(link, from) === target);
            preview.replaceChildren(previewChange({path:from,before,content},host));
          } catch { preview.textContent = t('atlas.linkError'); }
        });
        return h('details', {}, h('summary',{},t('atlas.linkProperty')), key,to,propose,preview);
      }
      const selectNote = (id: string | null): void => {
        selectedId = id;
        const n = id ? notes.find((x) => x.id === id) : undefined;
        card.hidden = !n;
        if (!n) return;
        const suggested = a.result.suggestions.items.filter((s) => s.a === n.id || s.b === n.id).map((s) => (s.a === n.id ? s.b : s.a));
        card.replaceChildren(
          h('h3', {}, n.title),
          h('p', { class: 'hint' }, [n.folder || '/', ...n.tags.map((x) => `#${x}`), group(n.id) ?? ''].filter(Boolean).join(' · ')),
          h('p', { class: 'atlas-excerpt' }, n.text.trim().replace(/\s+/g, ' ').slice(0, 320) || t('atlas.emptyExcerpt')),
          button(t('atlas.open'), () => finish({ open: n.id }), { className: 'primary' }),
          suggestedProperty(n.id, suggested),
          ...(suggested.length ? [h('h4', {}, t('atlas.suggested')), h('ul', { role: 'list' }, ...suggested.slice(0, 6).map((id) => h('li', {}, button(noteName(id), () => { visit.end(); el.select(id); selectNote(id); }, { className: 'link' }))))] : []),
        );
        // ATLAS-028: what the caller says of the item (its bridges to the other documents).
        void opts.card?.(n.id, (other) => { visit.end(); el.select(other); selectNote(other); }).then((more) => {
          if (more && selectedId === n.id && card.isConnected) card.append(more);
        });
      };
      const state = subset?.visit ?? visits.get(atlas) ?? { path: [], cursor: 0 };
      if (state.path.some(id => !index.has(id))) { state.path = []; state.cursor = 0; }
      if (!subset) visits.set(atlas, state);
      const route = driftRoute([...a.result.notes.keys()], notes.map(n => n.id), a.result.knn, a.edges, a.result.mode === 'meaning' && atlas.meaningOn());
      const visit = visitControls(state, () => selectedId ?? (opts.current && index.has(opts.current) ? opts.current : notes[0]?.id),
        route, (id, path) => { el.setPath(path); el.select(id); selectNote(id); }, () => el.setPath([]), atlas.key);
      function changeSubset(next?: Submap) {
        remember();
        leaveView?.();
        if (next) submaps.set(atlas, next);
        else submaps.delete(atlas);
        explorer(a);
      }
      const submap = submapControls(a, () => selectedId, () => state.path.slice(0, state.cursor + 1),
        (ids, label) => changeSubset({ids, label, visit:{path:[], cursor:0}}), subset ? () => changeSubset() : undefined);
      const layout = layoutControls(el,atlas,a,2);
      leaveView = () => { visit.pause(); layout.dispose(); };
      el.addEventListener('sa-select', (e) => {
        visit.end();
        selectNote((e as CustomEvent<{ id: string | null }>).detail?.id ?? null);
      });
      const controls = h('div', { class: 'atlas-controls' }, filter, ...[...kinds].map(([k, box]) => h('label', { class: 'check' }, box, ` ${t(`atlas.edge.${k}` as MessageKey)}`)));
      // Mount the canvas at its restored size, including the selected note's side card.
      const prior = subset ? subset.view : states.get('explorerexplorer');
      selectNote(prior?.selected ?? state.path[state.cursor] ?? null);
      panel.replaceChildren(dimensions('explorer'), modeNote(a.result), appearance.element, controls, submap, ...(subset ? [h('h3',{},subset.label)] : []), layout.element, visit.controls, h('div', { class: 'atlas-explorer' }, el, card));
      draw();
      if (el.isConnected) {
        visit.display();
        const saved = restore(el);
        if (saved) selectNote(saved.selected);
      }
      layout.start(!prior);
    }

    // ATLAS-007: the notes in three dimensions, by meaning; without WebGL 2, the explorer.
    async function space(a: FolderAnalysis): Promise<void> {
      const { supportsSpace } = await import('@semanticatlas/pwo');
      const toExplorer = button(t('atlas.tab.explorer'), () => void show('explorer'));
      if (!supportsSpace()) return void panel.replaceChildren(h('p', { class: 'hint' }, t('atlas.noWebgl')), toExplorer);
      panel.replaceChildren(busy('atlas.analysing'));
      let p: Awaited<ReturnType<FolderAtlas['project3d']>>;
      try { p = await atlas.project3d(); }
      catch (error) {
        if (tab === 'space') panel.replaceChildren(h('p',{role:'status'},t('atlas.projectionError',{reason:(error as Error).message})),toExplorer);
        return;
      }
      if (tab !== 'space') return;
      if (!p) return void panel.replaceChildren(h('p', { class: 'hint' }, t('atlas.spaceNeedsMeaning')), toExplorer);
      const { colours, legend } = groupEncoding(p.ids, a);
      const index = new Map(p.ids.map((id, i) => [id, i]));
      const edges = a.edges.flatMap((e) => (e.kind === 'link' && index.has(e.from) && index.has(e.to) ? [{ a: index.get(e.from)!, b: index.get(e.to)!, kind: 'link' as const }] : []));
      const el = document.createElement('sa-space') as SpaceElement;
      el.className = 'atlas-view';
      el.labels = { canvas: t('atlas.spaceCanvas'), noWebgl: t('atlas.noWebgl'), shown, selected, fallbackList: t('atlas.mapTable'), otherNotes: t('atlas.other') };
      el.data = { nodes: p.ids.map((id, i) => ({ id, label: noteName(id), x: p.x[i]!, y: p.y[i]!, z: p.z[i]!, colour: colours[i]!, size: 0.5 })), edges } as unknown as SpaceElement['data'];
      const key = h('ul', { class: 'atlas-space-legend', 'aria-label': t('atlas.legend') }, ...legend.map((entry) => h('li', {}, h('span', { class: 'atlas-swatch', style: `background-color: ${entry.colour}`, 'aria-hidden': 'true' }), ` ${entry.label} (${entry.count})`)));
      const {spaceControls} = await import('./space-controls');
      if (tab !== 'space' || !dialog.isConnected) return;
      const scene = spaceControls(el, atlas.key);
      const layout = layoutControls(el,atlas,a,3);
      leaveView = () => { layout.dispose(); scene.dispose(); };
      panel.replaceChildren(dimensions('space'), h('p', { class: 'hint' }, t('atlas.spaceHint')), layout.element, scene.element, key, el);
      const saved = restore(el); scene.refresh(); layout.start(!saved);
    }

    // ATLAS-008: how the notes are organised, against how they group by meaning.
    async function structure(): Promise<void> {
      panel.replaceChildren(busy('atlas.analysing'));
      const a = await analyze();
      const report: StructureReport = await atlas.structure(a);
      if (tab !== 'structure') return;
      const groupName = (id: number): string => a.result.clusters.find((c) => c.id === id)?.name ?? `#${id}`;
      const list = (title: string, items: HTMLElement[]): HTMLElement[] => [h('h3', {}, title), items.length ? h('ul', { role: 'list', class: 'atlas-report' }, ...items) : h('p', { class: 'hint' }, t('atlas.none'))];
      const dates = new Map(a.notes.map((n) => [n.id, n.dates.modified]));
      const groups = groupOverview(a.result.clusters, a.result.notes, dates);
      const format = new Intl.NumberFormat(document.documentElement.lang || 'en', { maximumFractionDigits: 2 });
      const resolution = h('input',{type:'range',min:0.2,max:5,step:0.1,value:preferences.resolution,'aria-label':t('atlas.resolution')});
      const value = h('output',{},String(preferences.resolution));
      resolution.oninput = () => {value.value = resolution.value;};
      resolution.onchange = () => {preferences.resolution = Number(resolution.value);savePreferences();analysis = undefined;void show('structure');};
      const groupCards = groups.map(({ id, name, members, years, undated }) => {
        const periods = years.map(([year, count]) => `${year} (${count})`);
        if (undated) periods.push(t('atlas.undatedCount', { count: undated }));
        return h('details', {},
          h('summary', {}, h('span',{class:'atlas-swatch',style:'background-color:'+colourOf(id),'aria-hidden':'true'}),' ', `${name} (${members.length})`),
          h('p', { class: 'hint' }, t('atlas.yearDistribution'), ' ', periods.join(' · ')),
          h('ol', {}, ...members.map((n) => h('li', {},
            button(noteName(n.id), () => finish({ open: n.id }), { className: 'link', title: n.id }),
            ' · ', t('atlas.centrality', { value: format.format(n.centrality) }), ' ', h('span',{class:'atlas-role'}, t(`atlas.role.${n.role}`)),
          ))),
        );
      });
      panel.replaceChildren(
        modeNote(a.result),
        h('h3', {}, t('atlas.by.group')),
        h('label',{},t('atlas.resolution'),' ',resolution,value),
        ...groupCards,
        ...list(
          t('atlas.misplaced'),
          report.misplaced.map((m) => h('li', {}, button(noteName(m.id), () => finish({ open: m.id }), { className: 'link' }), ' ', t('atlas.misplacedWhy', { folder: m.folder || '/', other: m.neighbourFolder || '/', share: Math.round(m.share * 100) }))),
        ),
        ...list(t('atlas.scattered'), report.scatteredFolders.map((f) => h('li', {}, t('atlas.scatteredWhy', { folder: f.folder || '/', size: f.size, groups: f.clusters.map((c) => `${groupName(c.cluster)} (${c.count})`).join(', ') })))),
        ...list(t('atlas.unlinkedGroups'), report.clustersWithoutLinks.map((c) => h('li', {}, t('atlas.unlinkedWhy', { group: groupName(c.cluster), size: c.size })))),
      );
    }

    dialog.append(
      h('h2', { id: 'notes-graph-title' }, opts.title ?? t('folder.graph')),
      h('p', { class: 'hint' }, opts.hint ?? t('folder.graphHint')),
      ...(opts.controls ? [opts.controls(finish)] : []),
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
    void show(tab);
  });
}
