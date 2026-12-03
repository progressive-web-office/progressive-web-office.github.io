import {
  buildTimeline,
  dailyNotes,
  randomItem,
  renderTimeline,
  renderTimelineChart,
  VISUALS_CSS,
  semanticBridge,
  VaultStatistics,
  type TimelinePeriod,
} from '@semanticatlas/web';
import { button, h } from '../../app/dom';
import { t } from '../../i18n';
import { noteName } from '../vault';
import type { FolderAnalysis, FolderAtlas } from './service';

type Open = (id: string) => void;
function noteList(ids: string[], open: Open) {
  return h(
    'ol',
    { class: 'atlas-detail-list' },
    ...ids.map((id) =>
      h(
        'li',
        {},
        button(noteName(id), () => open(id), { title: id })
      )
    )
  );
}
export function timeline(a: FolderAnalysis, open: Open) {
  const title = h('input', { type: 'search', 'aria-label': t('atlas.titleFilter'), placeholder: t('atlas.titleFilter') });
  const from = h('input', { type: 'date', 'aria-label': t('atlas.from') });
  const to = h('input', { type: 'date', 'aria-label': t('atlas.to') });
  const period = h(
    'select',
    { 'aria-label': t('atlas.period') },
    ...(['year', 'quarter', 'month'] as const).map((x) => h('option', { value: x }, t(`atlas.${x}`)))
  );
  const root = h('div', { class: 'atlas-data-table' }),
    details = h('div', { 'aria-live': 'polite' });
  const chart = h('div');
  const notes = a.notes.flatMap((n) => {
    const row = a.result.notes.get(n.id);
    return row ? [{ id: n.id, title: n.title, group: row.cluster, date: n.dates.modified ?? null }] : [];
  });
  const draw = () => {
    details.replaceChildren();
    chart.replaceChildren();
    if (from.value && to.value && from.value > to.value) {
      root.textContent = t('atlas.invalidDates');
      return;
    }
    const table = buildTimeline({
      notes,
      groups: a.result.clusters,
      period: period.value as TimelinePeriod,
      title: title.value,
      ...(from.value ? { from: from.value } : {}),
      ...(to.value ? { to: to.value } : {}),
    });
    renderTimelineChart(chart, table, {
      title: t('atlas.modifiedTimeline'),
      accessible: t('atlas.modifiedTimeline'),
      help: t('atlas.timelineHelp'),
      point: (group, period, count) => group + ' · ' + period + ' · ' + count,
    });
    renderTimeline(
      root,
      table,
      {
        caption: t('atlas.modifiedTimeline'),
        group: t('atlas.by.group'),
        undated: t('atlas.undated'),
        groupLabel: (n) => n,
        periodLabel: (n) => n,
        cellLabel: (g, p, n) => `${g} · ${p} (${n})`,
      },
      (d) => details.replaceChildren(noteList(d.ids, open))
    );
  };
  for (const control of [title, from, to, period]) control.oninput = draw;
  draw();
  return h(
    'section',
    {},
    h(
      'div',
      { class: 'atlas-controls' },
      title,
      h('label', {}, t('atlas.from'), ' ', from),
      h('label', {}, t('atlas.to'), ' ', to),
      period
    ),
    h('style', {}, VISUALS_CSS),
    chart,
    root,
    details
  );
}
export function discovery(a: FolderAnalysis, current: string | undefined, open: Open) {
  const selector = (label: string) =>
    h('select', { 'aria-label': label }, ...a.notes.map((n) => h('option', { value: n.id }, n.id)));
  const start = selector(t('atlas.from')),
    end = selector(t('atlas.to'));
  if (current && a.result.notes.has(current)) start.value = current;
  if (end.options.length > 1) end.selectedIndex = 1;
  const path = h('div', { 'aria-live': 'polite' });
  const random = button(t('atlas.randomNote'), () => {
    const n = randomItem(a.notes);
    if (n) open(n.id);
  });
  const daily = dailyNotes(
    a.notes.map((n) => ({ id: n.id, modified: n.dates.modified ?? NaN })),
    new Date().toISOString().slice(0, 10)
  );
  const bridge = button(t('atlas.bridge'), () => {
    const route = semanticBridge(a.result, start.value, end.value);
    path.replaceChildren(route ? noteList(route, open) : h('p', {}, t('atlas.noRoute')));
  });
  bridge.disabled = a.result.mode !== 'meaning';
  return h(
    'section',
    {},
    random,
    h('h3', {}, t('atlas.rediscover')),
    noteList(daily, open),
    h('h3', {}, t('atlas.bridge')),
    h('div', { class: 'atlas-controls' }, start, end, bridge),
    path,
    h('h3', {}, t('atlas.duplicates')),
    a.result.nearDuplicates.length
      ? h(
          'ul',
          {},
          ...a.result.nearDuplicates.map((pair) =>
            h(
              'li',
              {},
              button(noteName(pair.a), () => open(pair.a)),
              ' ↔ ',
              button(noteName(pair.b), () => open(pair.b)),
              ' · ',
              pair.similarity.toFixed(2)
            )
          )
        )
      : h('p', {}, t('atlas.none'))
  );
}
export async function statistics(atlas: FolderAtlas) {
  const { notes, edges } = await atlas.snapshot();
  const totals = new VaultStatistics();
  const incoming = new Map<string, number>(),
    resolved = new Map<string, number>(),
    unresolved = new Map<string, number>();
  for (const e of edges) {
    const counts = e.kind === 'link' ? resolved : unresolved;
    counts.set(e.from, (counts.get(e.from) ?? 0) + e.count);
    if (e.kind === 'link') incoming.set(e.to, (incoming.get(e.to) ?? 0) + e.count);
  }
  for (const n of notes)
    totals.add({
      path: n.id,
      folder: n.folder,
      body: n.text,
      bytes: n.bytes,
      created: NaN,
      modified: n.dates.modified ?? NaN,
      cached: true,
      tags: n.tags,
      properties: n.properties,
      headings: n.sections.map((s) => s.level),
      tasks: n.taskStates,
      resolved: resolved.get(n.id) ?? 0,
      unresolved: unresolved.get(n.id) ?? 0,
      incoming: incoming.get(n.id) ?? 0,
    });
  const stats = totals.result();
  const fmt = (v: number) => v.toLocaleString(document.documentElement.lang);
  const dl = h('dl', { class: 'atlas-statistics' });
  for (const key of [
    'notes',
    'bytes',
    'words',
    'characters',
    'headings',
    'unlinked',
    'resolved',
    'unresolved',
    'empty',
    'untagged',
    'medianWords',
  ] as const)
    dl.append(h('dt', {}, t(`atlas.stats.${key}`)), h('dd', {}, fmt(stats[key])));
  for (const key of ['open', 'done', 'other'] as const) {
    dl.append(h('dt', {}, t(`atlas.stats.tasks.${key}`)), h('dd', {}, fmt(stats.tasks[key])));
  }
  const history = atlas.indexRuns();
  return h(
    'section',
    {},
    h('h3', {}, t('atlas.folderStats')),
    dl,
    ...(['folders', 'tags', 'properties', 'propertyTypes', 'lengths', 'headingLevels', 'modified'] as const).map((key) =>
      h(
        'details',
        {},
        h('summary', {}, t(`atlas.stats.${key}`)),
        h('ul', {}, ...stats[key].map((v) => h('li', {}, v.name, ' · ', fmt(v.count))))
      )
    ),
    h('h3', {}, t('atlas.indexRuns')),
    history.length
      ? h(
          'ol',
          {},
          ...history.map((r) =>
            h(
              'li',
              {},
              new Date(r.date).toLocaleString(document.documentElement.lang),
              ' · ',
              t('atlas.indexRun', { total: r.total, seconds: (r.ms / 1000).toFixed(1) })
            )
          )
        )
      : h('p', {}, t('atlas.none'))
  );
}
