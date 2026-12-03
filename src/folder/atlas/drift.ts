import { driftStep, type AnalysisResult } from '@semanticatlas/pwo';
import { nextDriftStep } from '@semanticatlas/web';
import { button, h } from '../../app/dom';
import { t } from '../../i18n';
import type { AtlasEdge } from './input';

/** The neighbour matrix uses analysis order, which may differ from the folder listing. */
export function driftRoute(
  ids: string[],
  shown: string[],
  knn: AnalysisResult['knn'],
  edges: Pick<AtlasEdge, 'from' | 'to' | 'kind'>[],
  semantic: boolean
) {
  const indices = new Map(ids.map((id, i) => [id, i]));
  const visible = new Set(shown);
  const excluded = ids.flatMap((id, i) => (visible.has(id) ? [] : [i]));
  const links = new Map<string, Set<string>>();
  for (const { from, to, kind } of edges) {
    if (kind !== 'link' || !visible.has(from) || !visible.has(to)) continue;
    for (const [a, b] of [
      [from, to],
      [to, from],
    ] as const) {
      if (!links.has(a)) links.set(a, new Set());
      links.get(a)!.add(b);
    }
  }
  return (path: string[], adventurous = false): string | undefined => {
    const current = path[path.length - 1];
    if (!current) return;
    if (!semantic) {
      const choices = [...(links.get(current) ?? [])].filter((id) => !path.includes(id));
      return choices[adventurous ? Math.floor(Math.random() * choices.length) : 0];
    }
    if (adventurous) {
      const history = [...excluded.map((i) => ids[i]!), ...path].map((id) => ({ id, similarity: 0 }));
      return nextDriftStep(ids, knn, history, true)?.id;
    }
    const i = indices.get(current);
    if (i === undefined) return;
    const visited = new Set(excluded);
    for (const id of path) {
      const j = indices.get(id);
      if (j !== undefined) visited.add(j);
    }
    const step = driftStep(i, knn, visited);
    return step ? ids[step.next] : undefined;
  };
}

export interface Visit {
  path: string[];
  cursor: number;
}

/** Each play session owns a single timer and releases it when the view closes. */
export function visitControls(
  state: Visit,
  startAt: () => string | undefined,
  nextNote: (path: string[], adventurous?: boolean) => string | undefined,
  show: (id: string, path: string[]) => void,
  clearPath: () => void,
  folder: string
) {
  const key = 'pwo.atlas.drift.' + folder;
  const adventurous = h('input', { type: 'checkbox' });
  const pace = h(
    'select',
    { 'aria-label': t('atlas.driftPace') },
    ...[3, 6, 12, 30].map((seconds) => h('option', { value: seconds }, seconds + ' s'))
  );
  pace.value = '6';
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    adventurous.checked = saved.adventurous === true;
    if (['3', '6', '12', '30'].includes(saved.pace)) pace.value = saved.pace;
  } catch {
    /* Optional local preferences. */
  }
  let timer: number | undefined;
  const pause = () => {
    window.clearInterval(timer);
    timer = undefined;
  };
  function sync() {
    const active = state.path.length > 0;
    const canAdvance = active && (state.cursor + 1 < state.path.length || !!nextNote(state.path));
    if (!canAdvance) pause();
    start.hidden = active;
    start.disabled = !startAt();
    previous.hidden = next.hidden = play.hidden = stop.hidden = !active;
    previous.disabled = state.cursor === 0;
    play.disabled = next.disabled = !canAdvance;
    play.textContent = play.title = t(timer === undefined ? 'atlas.driftPlay' : 'rsvp.pause');
    status.textContent = active
      ? [t('atlas.driftStep', { n: state.cursor + 1 }), canAdvance ? '' : t('atlas.driftEnd')].filter(Boolean).join(' · ')
      : '';
  }
  function display() {
    if (state.path.length) show(state.path[state.cursor]!, state.path.slice(0, state.cursor + 1));
    sync();
  }
  function advance() {
    if (state.cursor + 1 === state.path.length) {
      const id = nextNote(state.path, adventurous.checked);
      if (!id) return sync();
      state.path.push(id);
    }
    state.cursor++;
    display();
  }
  function end() {
    pause();
    state.path = [];
    state.cursor = 0;
    clearPath();
    sync();
  }
  const start = button(t('atlas.drift'), () => {
    const id = startAt();
    if (!id) return;
    state.path = [id];
    state.cursor = 0;
    display();
    (next.disabled ? stop : next).focus();
  });
  const previous = button(t('atlas.driftPrev'), () => {
    pause();
    state.cursor--;
    display();
  });
  const next = button(t('atlas.driftNext'), () => {
    pause();
    advance();
  });
  const play = button(t('atlas.driftPlay'), () => {
    if (timer === undefined) timer = window.setInterval(advance, Number(pace.value) * 1000);
    else pause();
    sync();
  });
  const stop = button(t('atlas.driftStop'), () => {
    end();
    start.focus();
  });
  const status = h('span', { role: 'status' });
  pace.onchange = adventurous.onchange = () => {
    try {
      localStorage.setItem(key, JSON.stringify({ pace: pace.value, adventurous: adventurous.checked }));
    } catch {
      /* optional */
    }
    if (timer !== undefined) {
      pause();
      timer = window.setInterval(advance, Number(pace.value) * 1000);
    }
    sync();
  };
  const controls = h(
    'div',
    { class: 'atlas-controls', role: 'group', 'aria-label': t('atlas.drift') },
    start,
    previous,
    next,
    play,
    stop,
    h('label', {}, t('atlas.driftPace'), pace),
    h('label', {}, adventurous, ' ', t('atlas.adventurous')),
    status
  );
  sync();
  return { controls, display, pause, end };
}
