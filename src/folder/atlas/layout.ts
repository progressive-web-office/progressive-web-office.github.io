import { physicsEdges, type PhysicsClient, type ProjectionMethod } from '@semanticatlas/core';
import type { ExplorerElement, SpaceElement } from '@semanticatlas/web';
import { h } from '../../app/dom';
import { t } from '../../i18n';
import type { FolderAnalysis, FolderAtlas } from './service';

/** One simulation per mounted view. Discard frames and projections after a newer choice. */
export function layoutControls(el: ExplorerElement | SpaceElement, atlas: FolderAtlas, a: FolderAnalysis, dims: 2 | 3) {
  const selector = h(
    'select',
    { 'aria-label': t('atlas.layout') },
    h('option', { value: 'original' }, t('atlas.originalLayout')),
    ...(['umap', 'tsne', 'pacmap'] as const).map((method) =>
      h(
        'option',
        { value: method, disabled: !atlas.meaningOn() },
        method === 'tsne' ? 't-SNE' : method === 'umap' ? 'UMAP' : 'PaCMAP'
      )
    ),
    h('option', { value: 'physics' }, t('atlas.physics'))
  );
  const status = h('span', { role: 'status' });
  const slider = (key: 'anchor' | 'cohesion') =>
    h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: 0.1, 'aria-label': t(`atlas.${key}`) });
  const anchor = slider('anchor'),
    cohesion = slider('cohesion');
  const forces = h(
    'span',
    { hidden: true },
    h('label', {}, t('atlas.anchor'), anchor),
    h('label', {}, t('atlas.cohesion'), cohesion)
  );
  const storage = 'pwo.atlas.layout.' + dims + '.' + atlas.key;
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? '{}');
    if ([...selector.options].some((o) => o.value === saved.mode && !o.disabled)) selector.value = saved.mode;
    for (const [name, slider] of [
      ['anchor', anchor],
      ['cohesion', cohesion],
    ] as const) {
      if (Number.isFinite(saved[name])) slider.value = String(saved[name]);
    }
  } catch {
    /* Optional local preferences. */
  }
  function save() {
    try {
      localStorage.setItem(
        storage,
        JSON.stringify({ mode: selector.value, anchor: Number(anchor.value), cohesion: Number(cohesion.value) })
      );
    } catch {
      /* applies for this session */
    }
  }
  let worker: PhysicsClient | undefined;
  let generation = 0;
  let last: { x: Float32Array; y: Float32Array; z: Float32Array } | undefined;
  const apply = (positions: NonNullable<typeof last>) => {
    if (dims === 3) (el as SpaceElement).setLivePositions(positions.x, positions.y, positions.z);
    else (el as ExplorerElement).setLivePositions(positions.x, positions.y);
  };
  function dispose() {
    generation++;
    worker?.terminate();
    worker = undefined;
  }
  const tuning = () => ({ anchor: Number(anchor.value), cohesion: Number(cohesion.value) });
  anchor.oninput = cohesion.oninput = () => {
    save();
    worker?.setForces(tuning());
    worker?.reheat();
  };
  async function change(fit = true) {
    dispose();
    const token = generation;
    const mode = selector.value;
    status.textContent = '';
    forces.hidden = mode !== 'physics';
    const nodes = el.data.nodes;
    const xyz = {
      x: Float32Array.from(nodes, (n) => n.x),
      y: Float32Array.from(nodes, (n) => n.y),
      z: Float32Array.from(nodes, (n) => ('z' in n ? Number(n.z) : 0)),
    };
    if (mode === 'original') {
      last = xyz;
      apply(xyz);
      if (fit) el.fitAll();
      return;
    }
    status.textContent = t('atlas.analysing');
    try {
      const core = await atlas.core();
      if (token !== generation) return;
      if (mode === 'physics') {
        const sim = await core.physics();
        if (token !== generation) {
          sim.terminate();
          return;
        }
        worker = sim;
        const index = new Map(nodes.map((n, i) => [n.id, i]));
        const links = a.edges.flatMap((e) => {
          const x = index.get(e.from),
            y = index.get(e.to);
          return e.kind === 'link' && x !== undefined && y !== undefined ? [[x, y] as const] : [];
        });
        // kNN rows follow analysis order. Remap semantic edges into this projection's order.
        const ids = [...a.result.notes.keys()];
        const knn = a.result.knn;
        const edges = physicsEdges(
          nodes.length,
          links,
          { k: 0, neighbours: new Uint32Array(), similarities: new Float32Array() },
          { links: 1, semantic: 0, minSimilarity: 0 }
        );
        const rows = [...edges.rows],
          cols = [...edges.cols],
          weights = [...edges.weights];
        ids.forEach((id, i) => {
          const x = index.get(id);
          if (x === undefined) return;
          for (let offset = i * knn.k; offset < (i + 1) * knn.k; offset++) {
            const y = index.get(ids[knn.neighbours[offset]!]!);
            if (y !== undefined && y !== x && knn.similarities[offset]! > 0) {
              rows.push(x);
              cols.push(y);
              weights.push(knn.similarities[offset]!);
            }
          }
        });
        sim.onFrame((frame) => {
          if (token === generation) {
            last = { ...frame, z: frame.z ?? xyz.z };
            apply(last);
          }
        });
        sim.onError((message) => {
          if (token === generation) status.textContent = message;
        });
        sim.start({
          dims,
          n: nodes.length,
          edges: { rows: Uint32Array.from(rows), cols: Uint32Array.from(cols), weights: Float32Array.from(weights) },
          anchors: last ?? xyz,
          positions: last ?? xyz,
          groups: Uint32Array.from(nodes, (n) => a.result.notes.get(n.id)?.cluster ?? 0),
          forces: tuning(),
          frames: !matchMedia('(prefers-reduced-motion: reduce)').matches,
        });
        status.textContent = '';
      } else {
        const p = await core.project(mode as ProjectionMethod, { dims });
        if (token !== generation) return;
        if (p.skipped) {
          status.textContent = t('atlas.none');
          return;
        }
        const index = new Map(p.ids.map((id, i) => [id, i]));
        nodes.forEach((n, i) => {
          const j = index.get(n.id);
          if (j !== undefined) {
            xyz.x[i] = p.x[j]!;
            xyz.y[i] = p.y[j]!;
            xyz.z[i] = p.z[j] ?? 0;
          }
        });
        apply(xyz);
        last = xyz;
        if (fit) el.fitAll();
        status.textContent = t('atlas.shapeQuality', { n: Math.round(100 * p.quality.knnPreservation) });
      }
    } catch {
      if (token === generation) status.textContent = t('atlas.drawFailed');
    }
  }
  selector.onchange = () => {
    save();
    void change();
  };
  return {
    element: h('div', { class: 'atlas-controls' }, h('label', {}, t('atlas.layout'), ' ', selector), forces, status),
    dispose,
    start: (fit: boolean) => {
      if (selector.value !== 'original') void change(fit);
    },
    reapply: () => {
      if (last) apply(last);
    },
  };
}
