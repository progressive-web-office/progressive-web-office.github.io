import { categoricalColours, numericColours, sizes, type ExplorerData } from '@semanticatlas/pwo';
import { numericValues, sizeValues, SIZE_BY, type SizeBy } from '@semanticatlas/web';
import { h } from '../../app/dom';
import { t } from '../../i18n';
import { groupEncoding } from './focus';
import { variableOf, type AtlasNote } from './input';
import type { FolderAnalysis } from './service';

export const COLOUR_BY = [
  'group',
  'folder',
  'tag',
  'role',
  'modified',
  'links',
  'bridge',
  'isolation',
  'precursor',
  'activity',
  'pagerank',
] as const;
export type GraphColour = (typeof COLOUR_BY)[number];
type Choice = { colour: GraphColour; size: SizeBy };

export function appearanceControls(
  notes: AtlasNote[],
  a: FolderAnalysis,
  degree: (id: string) => number,
  initial: Choice,
  change: (value: Choice) => void
) {
  const ids = notes.map((n) => n.id);
  const names = new Map(a.result.clusters.map((g) => [g.id, g.name]));
  const group = (id: string) => names.get(a.result.notes.get(id)?.cluster ?? -1);
  const facts = new Map(
    a.notes.map((n) => [
      n.id,
      { folder: n.folder, tags: n.tags, date: n.dates.modified, modified: n.dates.modified ?? NaN, degree: degree(n.id) },
    ])
  );
  const context = { result: a.result, facts, now: Date.now() };
  const colour = h(
    'select',
    { 'aria-label': t('atlas.colourBy') },
    ...COLOUR_BY.map((k) => h('option', { value: k }, t(`atlas.by.${k}`)))
  );
  const size = h(
    'select',
    { 'aria-label': t('atlas.sizeBy') },
    ...SIZE_BY.map((k) =>
      h('option', { value: k }, k === 'fixed' ? t('atlas.fixed') : k === 'degree' ? t('atlas.by.links') : t(`atlas.by.${k}`))
    )
  );
  colour.value = initial.colour;
  size.value = initial.size;
  colour.onchange = size.onchange = () => change({ colour: colour.value as GraphColour, size: size.value as SizeBy });
  function encoding() {
    const by = colour.value as GraphColour;
    let colours: string[], legend: ExplorerData['legend'];
    if (by === 'group') {
      const enc = groupEncoding(ids, a);
      colours = enc.colours;
      legend = { type: 'categories', entries: enc.legend };
    } else if (by === 'folder' || by === 'tag' || by === 'role') {
      const categories =
        by === 'role'
          ? ids.map((id) => {
              const role = a.result.notes.get(id)?.role;
              return role ? t(`atlas.role.${role}`) : null;
            })
          : (variableOf(notes, by, group, degree) as (string | null)[]);
      const enc = categoricalColours(categories, { otherLabel: t('atlas.other'), missingLabel: t('atlas.missing') });
      colours = enc.colours;
      legend = { type: 'categories', entries: enc.legend };
    } else {
      const values =
        by === 'links' || by === 'modified'
          ? (variableOf(notes, by, group, degree) as number[])
          : numericValues(by, ids, context);
      const enc = numericColours(values);
      const label = (n: number) =>
        Number.isFinite(n)
          ? by === 'modified'
            ? new Date(n).toLocaleDateString()
            : n.toLocaleString(undefined, { maximumFractionDigits: 2 })
          : '';
      colours = enc.colours;
      const ramp = numericColours([0, 1, 2, 3, 4, 5, 6, 7, 8]).colours;
      legend = {
        type: 'scale',
        colours: ramp,
        minLabel: label(enc.min),
        maxLabel: label(enc.max),
        missing: { label: t('atlas.missing'), colour: '#9a9a9a' },
      };
    }
    return { colours, legend, radii: sizes(sizeValues(size.value as SizeBy, ids, context), ids.length) };
  }
  return {
    element: h(
      'div',
      { class: 'atlas-controls' },
      h('label', {}, t('atlas.colourBy'), ' ', colour),
      h('label', {}, t('atlas.sizeBy'), ' ', size)
    ),
    encoding,
  };
}
