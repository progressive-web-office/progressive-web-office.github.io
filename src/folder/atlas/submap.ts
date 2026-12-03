import { subsetFor, type NoteFacts, type SubmapKind } from '@semanticatlas/web';
import { button, h } from '../../app/dom';
import { t } from '../../i18n';
import type { FolderAnalysis } from './service';

export function submapNotes<T extends { id: string }>(notes: T[], ids: readonly string[]): T[] {
  const subset = new Set(ids);
  return notes.filter((n) => subset.has(n.id));
}

export function submapControls(
  a: FolderAnalysis,
  selected: () => string | null,
  path: () => string[],
  enter: (ids: string[], label: string) => void,
  back?: () => void
) {
  if (back) return button(t('atlas.fullMap'), back);
  const kinds = ['cluster', 'folder', 'tag', 'path'] as const;
  const select = h(
    'select',
    { 'aria-label': t('atlas.submap') },
    ...kinds.map((kind) =>
      h(
        'option',
        { value: kind },
        t(({ cluster: 'atlas.by.group', folder: 'atlas.by.folder', tag: 'atlas.by.tag', path: 'atlas.drift' } as const)[kind])
      )
    )
  );
  const status = h('span', { role: 'status' });
  const show = button(t('atlas.submap'), () => {
    const facts = new Map<string, NoteFacts>(
      a.notes.map((n) => [
        n.id,
        { folder: n.folder, tags: n.tags, date: n.dates.modified, modified: n.dates.modified ?? NaN, degree: 0 },
      ])
    );
    const subset = subsetFor(select.value as SubmapKind, {
      selected: selected(),
      result: a.result,
      facts,
      path: path(),
      label: t('atlas.drift'),
    });
    if ('error' in subset)
      status.textContent =
        subset.error === 'noSelection' ? t('atlas.pickSubmapNote') : t('atlas.submapBounds', { n: subset.count ?? 0 });
    else enter(subset.ids, subset.label);
  });
  return h('div', { class: 'atlas-controls' }, select, show, status);
}
