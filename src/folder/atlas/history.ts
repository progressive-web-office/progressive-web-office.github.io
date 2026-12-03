import type { AxisScores } from '@semanticatlas/pwo';
import { h } from '../../app/dom';
import { getLocale, t } from '../../i18n';
import type { FolderAnalysis } from './service';

interface Observation {
  day: string;
  groups: [string, number][];
  counts: number[];
  means: (number | null)[];
}
interface Series {
  axes: string[];
  rows: Observation[];
}

export function recordObservation(folder: string, axes: string[], row: Observation): Observation[] {
  const key = 'pwo.atlas.observations.' + folder;
  try {
    const all: Series[] = JSON.parse(localStorage.getItem(key) ?? '[]');
    const id = JSON.stringify(axes);
    const previous = all.find((entry) => JSON.stringify(entry.axes) === id);
    const rows = [...(previous?.rows ?? []).filter((r) => r.day !== row.day), row]
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-30);
    localStorage.setItem(key, JSON.stringify([{ axes, rows }, ...all.filter((entry) => entry !== previous)].slice(0, 8)));
    return rows;
  } catch {
    return [row];
  }
}

export function focusHistory(folder: string, axes: string[], scores: AxisScores, a: FolderAnalysis) {
  const sums = axes.map(() => 0),
    sizes = axes.map(() => 0);
  for (const note of scores.notes.values())
    note.scores.forEach((value, i) => {
      if (Number.isFinite(value)) {
        sums[i]! += value;
        sizes[i]!++;
      }
    });
  const groups = new Map<string, number>();
  for (const cluster of a.result.clusters) groups.set(cluster.name, (groups.get(cluster.name) ?? 0) + cluster.members.length);
  const rows = recordObservation(folder, axes, {
    day: new Date().toISOString().slice(0, 10),
    groups: [...groups],
    counts: axes.map((id) => scores.countByAxis.get(id) ?? 0),
    means: sums.map((sum, i) => (sizes[i] ? sum / sizes[i]! : null)),
  });
  const labels = [...new Set(rows.flatMap((r) => r.groups.map(([name]) => name)))];
  const options = [
    ...axes.map((name, i) => ({
      name: t('atlas.nearest') + ' · ' + name,
      values: rows.map((r) => r.counts[i] ?? 0),
      score: false,
    })),
    ...axes.map((name, i) => ({
      name: t('atlas.relevance') + ' · ' + name,
      values: rows.map((r) => r.means[i] ?? null),
      score: true,
    })),
    ...labels.map((name) => ({
      name: t('atlas.by.group') + ' · ' + name,
      values: rows.map((r) => new Map(r.groups).get(name) ?? 0),
      score: false,
    })),
  ];
  const choice = h(
    'select',
    { 'aria-label': t('atlas.historyMeasure') },
    ...options.map((entry, i) => h('option', { value: i }, entry.name))
  );
  const body = h('tbody'),
    table = h(
      'table',
      {},
      h(
        'thead',
        {},
        h('tr', {}, h('th', { scope: 'col' }, t('atlas.analysisDate')), h('th', { scope: 'col' }, t('atlas.historyMeasure')))
      ),
      body
    );
  const format = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 });
  const draw = () => {
    const series = options[Number(choice.value)]!;
    const max = series.score ? 1 : Math.max(1, ...series.values.map((v) => v ?? 0));
    body.replaceChildren(
      ...rows.map((r, i) => {
        const value = series.values[i];
        return h(
          'tr',
          {},
          h('th', { scope: 'row' }, r.day),
          h(
            'td',
            {},
            value == null
              ? '—'
              : h(
                  'span',
                  {},
                  h('meter', { min: series.score ? -1 : 0, max, value, 'aria-label': series.name }),
                  ' ',
                  format.format(value)
                )
          )
        );
      })
    );
  };
  choice.onchange = draw;
  draw();
  return h('details', {}, h('summary', {}, t('atlas.history')), h('p', {}, t('atlas.historyHint')), choice, table);
}
