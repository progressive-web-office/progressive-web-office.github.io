import {
  categoricalColours,
  colourOf,
  numericColours,
  type AxisScores,
  type ExplorerData,
  type ExplorerElement,
  type MapElement,
} from '@semanticatlas/pwo';
import { focusHistory } from './history';
import { renderGauge } from '@semanticatlas/web';
import { button, h } from '../../app/dom';
import { getLocale, t } from '../../i18n';
import { noteName } from '../vault';
import type { FolderAnalysis, FolderAtlas } from './service';

/** Wiki references in a focus use the saved note as an example vector. */
export function focusDefinition(line: string, ids: readonly string[]) {
  const examples = new Set<string>();
  const text = line
    .replace(/\[\[([^\]]+)\]\]/g, (_, reference: string) => {
      const target = reference.split('|')[0]!.trim();
      const matches = ids.filter((id) => id === target || id.replace(/\.(md|markdown)$/i, '') === target);
      if (matches.length !== 1) throw new Error(t('atlas.focusExampleMissing', { name: target }));
      examples.add(matches[0]!);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { id: line, ...(text ? { text } : {}), ...(examples.size ? { examples: [...examples] } : {}) };
}

export function matrixCell(ids: string[], notes: ReadonlyMap<string, { scores: number[] }>, axis: number) {
  let sum = 0,
    count = 0;
  for (const id of ids) {
    const score = notes.get(id)?.scores[axis];
    if (score !== undefined && Number.isFinite(score)) {
      sum += score;
      count++;
    }
  }
  return { count, mean: count ? sum / count : null };
}

export function groupEncoding(ids: string[], a: FolderAnalysis) {
  const names = new Map(a.result.clusters.map((g) => [String(g.id), g.name]));
  const groups = ids.map((id) => a.result.notes.get(id)?.cluster?.toString() ?? null);
  const enc = categoricalColours(groups, {
    max: Infinity,
    colourOf: (id) => colourOf(Number(id)),
    missingLabel: t('atlas.missing'),
  });
  return { colours: enc.colours, legend: enc.legend.map((e) => ({ ...e, label: names.get(e.label) ?? e.label })) };
}

export function focusMap(
  panel: HTMLElement,
  map: MapElement,
  a: FolderAnalysis,
  atlas: FolderAtlas,
  restore: (el: ExplorerElement | MapElement) => unknown,
  remember: () => void,
  open: (id: string) => void
) {
  const storageKey = 'pwo.atlas.focus.' + atlas.key;
  const input = h('textarea', { rows: 2, 'aria-label': t('atlas.focusInput') });
  let initial = 'group';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (typeof saved.text === 'string') input.value = saved.text;
    if (['group', 'nearest', 'relevance'].includes(saved.mode)) initial = saved.mode;
  } catch {
    /* The controls also work without storage. */
  }
  const mode = h(
    'select',
    { 'aria-label': t('atlas.colourBy') },
    h('option', { value: 'group' }, t('atlas.by.group')),
    h('option', { value: 'nearest' }, t('atlas.nearest')),
    h('option', { value: 'relevance' }, t('atlas.relevance'))
  );
  mode.value = initial;
  const axis = h('select', { 'aria-label': t('atlas.focusAxis') });
  const plot = document.createElement('sa-explorer') as ExplorerElement;
  plot.className = 'atlas-view';
  plot.hidden = true;
  plot.labels = {
    canvas: t('atlas.mapCanvas'),
    legend: t('atlas.legend'),
    selected: (name) => t('folder.graphSelected', { name }),
    shown: (n, total) => t('atlas.shown', { n, total }),
  };
  const status = h('span', { role: 'status' });
  const report = h('div', { class: 'atlas-focus-report' });
  const points = a.notes.filter((n) => a.result.notes.has(n.id));
  const ids = points.map((n) => n.id);
  const number = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 });
  let result: AxisScores | undefined;
  let history: HTMLElement | undefined;
  let texts: string[] = [];
  let request = 0;
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ text: input.value, mode: mode.value, axis: axis.value }));
    } catch {
      /* optional */
    }
  }
  function display() {
    const coloured = !!result && mode.value !== 'group';
    if (plot.hidden === coloured) remember();
    map.hidden = coloured;
    plot.hidden = !coloured;
    axis.hidden = mode.value !== 'relevance' || !result;
    if (!coloured || !result) {
      if (!map.hidden) restore(map);
      return;
    }
    const column = Number(axis.value) || 0;
    const entries = ids.map((id) => result!.notes.get(id));
    let colours: string[], legend: ExplorerData['legend'];
    if (mode.value === 'nearest') {
      const enc = categoricalColours(
        entries.map((n) => n?.nearest),
        { max: Infinity, colourOf: (name) => colourOf(texts.indexOf(name)), missingLabel: t('atlas.missing') }
      );
      colours = enc.colours;
      legend = { type: 'categories', entries: enc.legend };
    } else {
      colours = entries.map((n) => (n ? rankColour(n.centiles[column]!) : '#9a9a9a'));
      legend = {
        type: 'scale',
        colours: ramp,
        minLabel: t('atlas.lowRank'),
        maxLabel: t('atlas.highRank'),
        missing: { colour: '#9a9a9a', label: t('atlas.missing') },
      };
    }
    const saved = plot.getViewState();
    plot.data = {
      nodes: points.map((n, i) => {
        const r = a.result.notes.get(n.id)!;
        return { id: n.id, label: n.title, x: r.x, y: r.y, size: r.centrality, colour: colours[i]! };
      }),
      edges: [],
      legend,
    };
    if (saved && !firstPlot) plot.setViewState(saved);
    else restore(plot);
    firstPlot = false;
  }
  let firstPlot = true;
  const ramp = numericColours(Array.from({ length: 9 }, (_, i) => i)).colours;
  const rankColour = (centile: number) => ramp[Math.min(8, Math.floor((centile * 9) / 100))]!;
  function timeline(scores: AxisScores) {
    const col = Number(axis.value) || 0;
    const entries = points
      .filter((n) => n.dates.modified !== undefined && scores.notes.has(n.id))
      .sort((left, right) => left.dates.modified! - right.dates.modified!);
    const table = h(
      'table',
      {},
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ...['atlas.by.modified', 'folder.graphNote', 'atlas.by.group', 'atlas.nearest', 'atlas.relevance'].map((k) =>
            h('th', { scope: 'col' }, t(k as import('../../i18n').MessageKey))
          )
        )
      )
    );
    const names = new Map(a.result.clusters.map((g) => [g.id, g.name]));
    const rows = h('tbody');
    for (const n of entries) {
      const scoresForNote = scores.notes.get(n.id)!;
      const value = scoresForNote.scores[col]!;
      const meter = h('div');
      renderGauge(meter, { min: -1, max: 1, value, label: texts[col]!, unavailable: t('atlas.missing') });
      rows.append(
        h(
          'tr',
          {},
          h('td', {}, new Date(n.dates.modified!).toLocaleDateString(getLocale())),
          h(
            'td',
            {},
            button(n.title, () => open(n.id))
          ),
          h('td', {}, names.get(a.result.notes.get(n.id)!.cluster) ?? '—'),
          h('td', {}, scoresForNote.nearest),
          h('td', {}, meter)
        )
      );
    }
    table.append(rows);
    const graph = h('div', { class: 'atlas-time-plot' });
    const from = entries[0]?.dates.modified;
    const to = entries.at(-1)?.dates.modified;
    if (from !== undefined && to !== undefined) {
      for (const note of entries) {
        const date = note.dates.modified!;
        const entry = scores.notes.get(note.id)!;
        const score = entry.scores[col]!;
        const x = to === from ? 50 : ((date - from) * 100) / (to - from);
        const y = (1 - Math.max(-1, Math.min(1, score))) * 50;
        const dot = button(note.title, () => open(note.id), { text: '', title: note.title + ' · ' + number.format(score) });
        dot.tabIndex = -1; // Keyboard access to every note is provided by the dated table below.
        dot.style.left = x + '%';
        dot.style.top = y + '%';
        dot.style.backgroundColor =
          mode.value === 'nearest'
            ? colourOf(texts.indexOf(entry.nearest))
            : mode.value === 'relevance'
              ? rankColour(entry.centiles[col]!)
              : colourOf(a.result.notes.get(note.id)!.cluster);
        graph.append(dot);
      }
    }
    const range =
      from === undefined || to === undefined
        ? ''
        : [from, to].map((d) => new Date(d).toLocaleDateString(getLocale())).join(' — ');
    return h(
      'details',
      {},
      h('summary', {}, t('atlas.focusTime'), ' · ', texts[col]!),
      ...(entries.length
        ? [
            h(
              'figure',
              { class: 'atlas-time' },
              h('div', { class: 'atlas-time-scale' }, h('span', {}, '+1'), h('span', {}, '0'), h('span', {}, '−1')),
              graph,
              h('figcaption', {}, range)
            ),
          ]
        : []),
      table
    );
  }
  function matrix(scores: AxisScores) {
    const members = h('div', { 'aria-live': 'polite' });
    const rows = a.result.clusters.map((g) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row' }, g.name),
        ...texts.map((_, i) => {
          const { count, mean } = matrixCell(g.members, scores.notes, i);
          const cell = h('td', {}, mean === null ? '—' : `${number.format(mean)} (${count})`);
          if (mean !== null) {
            const explore = button(
              cell.textContent!,
              () => {
                const ranked = g.members
                  .filter((id) => scores.notes.has(id))
                  .sort((left, right) => scores.notes.get(right)!.scores[i]! - scores.notes.get(left)!.scores[i]!);
                members.replaceChildren(
                  h('strong', {}, g.name, ' · ', texts[i]!),
                  h(
                    'ol',
                    {},
                    ...ranked.map((id) =>
                      h(
                        'li',
                        {},
                        button(noteName(id), () => open(id)),
                        ' ',
                        number.format(scores.notes.get(id)!.scores[i]!)
                      )
                    )
                  )
                );
              },
              { title: g.name + ' · ' + texts[i] }
            );
            cell.replaceChildren(explore);
            cell.style.background = `color-mix(in srgb, var(--accent) ${10 + (mean + 1) * 18}%, var(--surface))`;
          }
          return cell;
        })
      )
    );
    return h(
      'div',
      {},
      h(
        'table',
        {},
        h('caption', {}, t('atlas.focusMatrix')),
        h(
          'thead',
          {},
          h('tr', {}, h('th', { scope: 'col' }, t('atlas.by.group')), ...texts.map((text) => h('th', { scope: 'col' }, text)))
        ),
        h('tbody', {}, ...rows)
      ),
      members
    );
  }
  async function calculate() {
    const version = ++request;
    const targets = [
      ...new Set(
        input.value
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      ),
    ];
    status.textContent = targets.length ? t('atlas.analysing') : t('atlas.focusInput');
    if (!targets.length) {
      result = undefined;
      report.replaceChildren();
      display();
      save();
      return;
    }
    try {
      let definitions;
      try {
        definitions = targets.map((text) => focusDefinition(text, ids));
      } catch (error) {
        result = undefined;
        report.replaceChildren();
        display();
        status.textContent = (error as Error).message;
        return;
      }
      const core = await atlas.core();
      const scores = await core.scoreAxes(definitions, { ids });
      if (version !== request || !panel.contains(map)) return;
      const previousAxis = axis.selectedOptions[0]?.textContent;
      texts = targets;
      result = scores;
      axis.replaceChildren(...texts.map((text, i) => h('option', { value: i }, text)));
      if (previousAxis && texts.includes(previousAxis)) axis.value = String(texts.indexOf(previousAxis));
      else if (firstPlot) {
        try {
          const prior = JSON.parse(localStorage.getItem(storageKey) ?? '{}').axis;
          if (axis.options[Number(prior)]) axis.value = String(prior);
        } catch {
          /* optional */
        }
      }
      status.textContent = t('atlas.focusCount', { n: scores.notes.size, total: ids.length });
      history = focusHistory(atlas.key, texts, scores, a);
      report.replaceChildren(matrix(scores), timeline(scores), history);
      display();
      save();
    } catch {
      if (version !== request || !panel.contains(map)) return;
      result = undefined;
      report.replaceChildren();
      display();
      status.textContent = t('atlas.focusFailed');
    }
  }
  const apply = button(t('atlas.focusApply'), () => {
    if (mode.value === 'group') mode.value = 'relevance';
    void calculate();
  });
  const editor = h(
    'details',
    {},
    h('summary', {}, t('atlas.focusAxis')),
    h('label', {}, t('atlas.focusInput'), input),
    h('p', { class: 'hint' }, t('atlas.focusExamples')),
    apply
  );
  mode.onchange = () => {
    if (mode.value !== 'group' && !result) {
      editor.open = true;
      void calculate();
    } else {
      display();
      save();
      if (result) report.replaceChildren(matrix(result), timeline(result), ...(history ? [history] : []));
    }
  };
  axis.onchange = () => {
    display();
    save();
    if (result) report.replaceChildren(matrix(result), timeline(result), ...(history ? [history] : []));
  };
  const controls = h('div', { class: 'atlas-controls' }, h('label', {}, t('atlas.colourBy'), ' ', mode), axis, status);
  panel.insertBefore(controls, map);
  panel.insertBefore(editor, map);
  panel.append(plot, report);
  axis.hidden = true;
  if (input.value.trim() && mode.value !== 'group') void calculate();
  plot.addEventListener('sa-select', (e) => {
    const id = (e as CustomEvent<{ id: string | null }>).detail.id;
    preview.replaceChildren();
    if (id && result) {
      const entry = result.notes.get(id);
      preview.append(
        button(noteName(id), () => open(id)),
        entry ? ' · ' + texts.map((text, i) => text + ' ' + number.format(entry.scores[i]!)).join(' · ') : t('atlas.missing')
      );
    }
  });
  const preview = h('div', { 'aria-live': 'polite' });
  panel.insertBefore(preview, plot);
  mode.addEventListener('change', () => preview.replaceChildren());
}
