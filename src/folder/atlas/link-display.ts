import { categoricalColours, colourOf, numericColours, sizes, type RelationsElement } from '@semanticatlas/core';
import { h } from '../../app/dom';
import { t } from '../../i18n';
import { isFileNode, meaningCount } from '../graph';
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

/** EMBED-021: whether the notes are linked by meaning in the graph of this folder (off by default), and to how many notes each (1 to 10, 3 by default). */
export function meaningChoice(key: string): { shown: boolean; count: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(key)) ?? '{}');
    return { shown: saved?.meaning === true, count: meaningCount(saved?.meaningCount) };
  } catch {
    return { shown: false, count: meaningCount(undefined) };
  }
}

/**
 * Change visual encodings and edge overlays without restarting the force
 * layout. EMBED-019: with `files`, a choice shows the inserted files too
 * (`change` draws the graph again); they are drawn in a colour of their own.
 * EMBED-021: with `meaning`, a choice links the notes to the notes closest to
 * them in meaning, `available` only while the meaning of the notes is on;
 * `change` finds them again, then `setMeaning` gives the pairs to draw.
 */
export function linkDisplay(
  el: RelationsElement,
  a: FolderAnalysis | undefined,
  degree: (id: string) => number,
  key: string,
  tags?: (id: string) => readonly string[],
  files?: { change(shown: boolean): void },
  meaning?: { available: boolean; change(): void }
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
  // EMBED-021: kept while the meaning of the notes is off, shown off and disabled then.
  const savedMeaning = meaningChoice(key);
  const showMeaning = h('input', { type: 'checkbox', disabled: !meaning?.available });
  showMeaning.checked = !!meaning?.available && savedMeaning.shown;
  const meaningNotes = h('input', { type: 'number', min: '1', max: '10', step: '1', value: String(savedMeaning.count), 'aria-label': t('folder.graphMeaningCount') });
  const meaningStatus = h('span', { class: 'hint atlas-meaning-status', 'aria-live': 'polite' }, meaning && !meaning.available ? t('folder.graphMeaningOff') : '');
  let meaningPairs: readonly (readonly [string, string])[] = [];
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
    const byMeaning = showMeaning.checked && meaningPairs.length;
    legend.replaceChildren(
      ...entries.map((e) =>
        h('li', {}, h('span', { class: 'atlas-swatch', style: `background-color:${e.colour}` }), ' ', e.label)
      ),
      // EMBED-021: a dashed line, as the links by meaning are drawn.
      ...(byMeaning ? [h('li', {}, h('span', { class: 'atlas-swatch atlas-swatch-meaning' }), ' ', `${t('folder.graphMeaning')} (${meaningPairs.length})`)] : [])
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
    // EMBED-021: undirected and dashed, apart from the written links; they do not move the notes.
    if (byMeaning) for (const [from, to] of meaningPairs) overlays.push({ from, to, kind: 'semantic' });
    el.setOverlays(overlays);
  }
  const meaningControls = (): void => {
    meaningNotes.disabled = !showMeaning.checked;
  };
  meaningControls();
  for (const control of [colour, size, semantic, suggested, showFiles, showMeaning, meaningNotes])
    control.onchange = () => {
      if (control === meaningNotes) meaningNotes.value = String(meaningCount(meaningNotes.value));
      try {
        localStorage.setItem(
          storage,
          JSON.stringify({
            colour: colour.value,
            size: size.value,
            semantic: semantic.checked,
            suggested: suggested.checked,
            files: showFiles.checked,
            meaning: showMeaning.disabled ? savedMeaning.shown : showMeaning.checked,
            meaningCount: meaningCount(meaningNotes.value),
          })
        );
      } catch {
        /* optional */
      }
      if (control === showFiles) files?.change(showFiles.checked);
      else if (control === showMeaning || control === meaningNotes) {
        meaningControls();
        if (!showMeaning.checked) meaningPairs = [];
        draw();
        meaning?.change();
      } else draw();
    };
  return {
    draw,
    /** EMBED-021: the pairs of notes linked by meaning, drawn while the choice is on. */
    setMeaning(pairs: readonly (readonly [string, string])[]) {
      meaningPairs = pairs;
      draw();
    },
    /** EMBED-021: what the links by meaning are waiting for, or why there are none. */
    meaningStatus(text: string) {
      meaningStatus.textContent = text;
    },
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
        ...(files ? [h('label', { title: t('folder.graphFilesTitle') }, showFiles, ' ', t('folder.graphFiles'))] : []),
        ...(meaning
          ? [
              h(
                'span',
                { class: 'atlas-meaning-links' },
                h('label', { title: t(meaning.available ? 'folder.graphMeaningTitle' : 'folder.graphMeaningOff') }, showMeaning, ' ', t('folder.graphMeaning')),
                ' ',
                meaningNotes,
                ' ',
                meaningStatus
              ),
            ]
          : [])
      ),
      legend
    ),
  };
}
