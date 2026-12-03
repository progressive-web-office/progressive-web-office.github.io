import { categoricalColours, colourOf, numericColours, sizes, type RelationsElement } from '@semanticatlas/core';
import { h } from '../../app/dom';
import { t } from '../../i18n';
import type { FolderAnalysis } from './service';

/** Change visual encodings and edge overlays without restarting the force layout. */
export function linkDisplay(
  el: RelationsElement,
  a: FolderAnalysis | undefined,
  degree: (id: string) => number,
  key: string,
  tags?: (id: string) => readonly string[]
) {
  const values = ['group', 'folder', 'tag', 'links'] as const;
  const colour = h(
    'select',
    { 'aria-label': t('atlas.colourBy') },
    ...values.map((v) => h('option', { value: v }, t(`atlas.by.${v}`)))
  );
  const size = h(
    'select',
    { 'aria-label': t('atlas.sizeBy') },
    h('option', { value: 'links' }, t('atlas.by.links')),
    h('option', { value: 'fixed' }, t('atlas.fixed'))
  );
  const semantic = h('input', { type: 'checkbox', disabled: !a?.result.knn.k });
  const suggested = h('input', { type: 'checkbox', disabled: !a?.result.suggestions.items.length });
  const legend = h('ul', { class: 'atlas-space-legend', 'aria-label': t('atlas.legend') });
  const nodes = el.data.nodes;
  const noteById = new Map(a?.notes.map((n) => [n.id, n]));
  const names = new Map(a?.result.clusters.map((g) => [String(g.id), g.name]));
  const storage = 'pwo.atlas.links.' + key;
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? '{}');
    if (values.includes(saved.colour)) colour.value = saved.colour;
    if (saved.size === 'fixed') size.value = 'fixed';
    semantic.checked = !semantic.disabled && saved.semantic === true;
    suggested.checked = !suggested.disabled && saved.suggested === true;
  } catch {
    /* defaults */
  }
  function draw() {
    const by = colour.value;
    const counts = nodes.map((n) => degree(n.id));
    const categories = nodes.map((n) => {
      if (by === 'group') return n.group === undefined ? null : String(n.group);
      if (by === 'folder') return n.id.slice(0, Math.max(0, n.id.lastIndexOf('/'))) || '/';
      return noteById.get(n.id)?.tags[0] ?? tags?.(n.id)[0] ?? null;
    });
    const enc = categoricalColours(categories, {
      ...(by === 'group' ? { max: Infinity, colourOf: (s: string) => colourOf(Number(s)) } : {}),
      otherLabel: t('atlas.other'),
      missingLabel: t('atlas.missing'),
    });
    const colours = by === 'links' ? numericColours(counts).colours : enc.colours;
    const radii = sizes(counts);
    el.setNodeStyles(
      nodes.map((n, i) => ({
        id: n.id,
        colour: colours[i]!,
        size: size.value === 'fixed' ? 0.5 : radii[i],
        colourLabel:
          by === 'links'
            ? String(counts[i])
            : by === 'group'
              ? (names.get(categories[i] ?? '') ?? t('atlas.missing'))
              : (categories[i] ?? t('atlas.missing')),
        sizeLabel: size.value === 'fixed' ? t('atlas.fixed') : String(counts[i]),
      }))
    );
    const entries =
      by === 'links'
        ? [...new Set(counts)]
            .sort((x, y) => x - y)
            .filter((_, i, arr) => !i || i === arr.length - 1)
            .map((count) => ({ colour: colours[counts.indexOf(count)]!, label: String(count) }))
        : enc.legend.map((e) => ({
            colour: e.colour,
            label: `${(by === 'group' ? names.get(e.label) : undefined) ?? e.label} (${e.count})`,
          }));
    legend.replaceChildren(
      ...entries.map((e) =>
        h('li', {}, h('span', { class: 'atlas-swatch', style: `background-color:${e.colour}` }), ' ', e.label)
      )
    );
    const overlays: NonNullable<typeof el.data.overlays> = [];
    if (a && semantic.checked) {
      const ids = [...a.result.notes.keys()],
        knn = a.result.knn;
      const seen = new Set<string>();
      ids.forEach((from, i) => {
        for (let j = 0; j < knn.k; j++) {
          const to = ids[knn.neighbours[i * knn.k + j]!];
          if (!to || to === from) continue;
          const pair = JSON.stringify(from < to ? [from, to] : [to, from]);
          if (seen.has(pair)) continue;
          seen.add(pair);
          overlays.push({ from, to, kind: 'semantic' });
        }
      });
    }
    if (a && suggested.checked)
      for (const edge of a.result.suggestions.items) overlays.push({ from: edge.a, to: edge.b, kind: 'suggested' });
    el.setOverlays(overlays);
  }
  for (const control of [colour, size, semantic, suggested])
    control.onchange = () => {
      try {
        localStorage.setItem(
          storage,
          JSON.stringify({ colour: colour.value, size: size.value, semantic: semantic.checked, suggested: suggested.checked })
        );
      } catch {
        /* optional */
      }
      draw();
    };
  return {
    draw,
    element: h(
      'div',
      {},
      h(
        'div',
        { class: 'atlas-controls' },
        h('label', {}, t('atlas.colourBy'), ' ', colour),
        h('label', {}, t('atlas.sizeBy'), ' ', size),
        h('label', {}, semantic, ' ', t('atlas.semanticEdges')),
        h('label', {}, suggested, ' ', t('atlas.edge.suggested'))
      ),
      legend
    ),
  };
}
