import { categoricalColours, colourOf, numericColours, sizes, type RelationsElement } from '@semanticatlas/core';
import { h } from '../../app/dom';
import { t } from '../../i18n';
import { isFileNode } from '../graph';
import type { FolderAnalysis } from './service';

const storageKey = (key: string): string => 'pwo.atlas.links.' + key;

/** EMBED-019: the colour of the files in the graph, apart from those of the notes. */
export const FILE_COLOUR = '#b45309';

/** EMBED-019: whether the inserted files are shown in the graph of this folder (off by default), kept with the other choices of the graph. */
export function filesShown(key: string): boolean {
  try {
    return JSON.parse(localStorage.getItem(storageKey(key)) ?? '{}')?.files === true;
  } catch {
    return false;
  }
}

/**
 * Change visual encodings and edge overlays without restarting the force
 * layout. EMBED-019: with `files`, a choice shows the inserted files too
 * (`change` draws the graph again); they are drawn in a colour of their own.
 */
export function linkDisplay(
  el: RelationsElement,
  a: FolderAnalysis | undefined,
  degree: (id: string) => number,
  key: string,
  tags?: (id: string) => readonly string[],
  files?: { change(shown: boolean): void }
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
  const showFiles = h('input', { type: 'checkbox' });
  showFiles.checked = filesShown(key);
  const legend = h('ul', { class: 'atlas-space-legend', 'aria-label': t('atlas.legend') });
  // EMBED-019: the files keep their own colour; the choices colour the notes.
  const all = el.data.nodes;
  const nodes = all.filter((n) => !isFileNode(n));
  const fileCount = all.length - nodes.length;
  const noteById = new Map(a?.notes.map((n) => [n.id, n]));
  const names = new Map(a?.result.clusters.map((g) => [String(g.id), g.name]));
  const storage = storageKey(key);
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
    const files = all.filter(isFileNode);
    const fileRadii = sizes(files.map((n) => degree(n.id)));
    el.setNodeStyles([
      ...nodes.map((n, i) => ({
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
      })),
      ...files.map((n, i) => ({
        id: n.id,
        colour: FILE_COLOUR,
        size: size.value === 'fixed' ? 0.5 : fileRadii[i],
        colourLabel: t('folder.graphFile'),
        sizeLabel: size.value === 'fixed' ? t('atlas.fixed') : String(degree(n.id)),
      })),
    ]);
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
    if (fileCount) entries.push({ colour: FILE_COLOUR, label: `${t('folder.graphFiles')} (${fileCount})` });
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
  for (const control of [colour, size, semantic, suggested, showFiles])
    control.onchange = () => {
      try {
        localStorage.setItem(
          storage,
          JSON.stringify({ colour: colour.value, size: size.value, semantic: semantic.checked, suggested: suggested.checked, files: showFiles.checked })
        );
      } catch {
        /* optional */
      }
      if (control === showFiles) files?.change(showFiles.checked);
      else draw();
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
        h('label', {}, suggested, ' ', t('atlas.edge.suggested')),
        ...(files ? [h('label', { title: t('folder.graphFilesTitle') }, showFiles, ' ', t('folder.graphFiles'))] : [])
      ),
      legend
    ),
  };
}
