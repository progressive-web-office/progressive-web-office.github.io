import { answerPrompt, editPrompt, parseAnswer, parseEdits, type AnswerSource } from '@semanticatlas/web';
import { previewChange, type ReviewHost } from './review';
import { button, h } from '../../app/dom';
import { searchWeb } from './web-sources';
import { getLocale, t } from '../../i18n';
import { activeProfile, loadAiSettings } from '../../ai/settings';
import type { FolderAtlas } from './service';

/** The prompt is frozen and visible before the user chooses the destination-specific send action. */
export async function researchPanel(atlas: FolderAtlas, signal: AbortSignal, open: (id: string) => void, host?: ReviewHost) {
  const notes = await atlas.notes();
  const byId = new Map(notes.map((n) => [n.id, n]));
  const question = h('textarea', { rows: 3, 'aria-label': t('atlas.question') });
  const list = h('div'),
    review = h('div'),
    result = h('div', { 'aria-live': 'polite' });
  const selected = new Map<string, AnswerSource>();
  const external = new Set<string>();
  const externalList = h('div');
  let generation = 0;
  function reset() {
    generation++;
    list.replaceChildren();
    review.replaceChildren();
    result.replaceChildren();
    selected.clear();
    externalList.replaceChildren();
    external.clear();
  }
  async function find() {
    reset();
    const token = generation;
    const q = question.value.trim();
    if (!q) return;
    const hits = atlas.meaningOn() ? await atlas.search(q, 12).catch(() => []) : [];
    if (signal.aborted || token !== generation) return;
    const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matches = hits.length
      ? hits.flatMap((hit) => {
          const n = byId.get(hit.id);
          if (!n) return [];
          return [{ path: n.id, excerpt: n.text.slice(hit.passage?.start ?? 0, hit.passage?.end).slice(0, 1000) }];
        })
      : notes
          .map((n) => ({
            note: n,
            count: words.reduce((count, w) => count + Number((n.title + ' ' + n.text).toLocaleLowerCase().includes(w)), 0),
          }))
          .filter((x) => x.count)
          .sort((a, b) => b.count - a.count)
          .slice(0, 12)
          .map((x) => ({ path: x.note.id, excerpt: x.note.text.slice(0, 1000) }));
    if (!matches.length) list.append(h('p', {}, t('atlas.none')));
    for (const [i, source] of Array.from(new Map(matches.map((item) => [item.path, item])).values()).entries())
      addSource(list, source, i < 5);
  }
  function addSource(container: HTMLElement, source: AnswerSource, checked: boolean) {
    if (checked) selected.set(source.path, source);
    const box = h('input', { type: 'checkbox', checked });
    box.onchange = () => {
      generation++;
      review.replaceChildren();
      result.replaceChildren();
      if (box.checked) selected.set(source.path, source);
      else selected.delete(source.path);
    };
    container.append(h('details', {}, h('summary', {}, h('label', {}, box, ' ', source.path)), h('p', {}, source.excerpt)));
  }
  const query = h('input', { type: 'search', 'aria-label': t('atlas.webQuery') });
  const provider = h(
    'select',
    { 'aria-label': t('atlas.webSearch') },
    h('option', { value: 'wiki' }, 'Wikipedia'),
    h('option', { value: 'brave' }, 'Brave Search')
  );
  const apiKey = h('input', {
    type: 'password',
    'aria-label': 'Brave Search API key',
    placeholder: 'Brave Search API key',
    autocomplete: 'off',
    hidden: true,
  });
  provider.onchange = () => {
    apiKey.hidden = provider.value !== 'brave';
  };
  const search = button(t('atlas.webSubmit'), async () => {
    if (!query.value.trim() || (provider.value === 'brave' && !apiKey.value.trim())) return;
    const token = ++generation;
    for (const path of external) selected.delete(path);
    external.clear();
    externalList.replaceChildren();
    review.replaceChildren();
    result.replaceChildren();
    try {
      const sources = await searchWeb(
        query.value.trim(),
        provider.value === 'brave' ? apiKey.value.trim() : '',
        getLocale(),
        signal
      );
      if (token !== generation || signal.aborted) return;
      for (const source of sources) {
        if (external.has(source.path) || byId.has(source.path)) continue;
        external.add(source.path);
        addSource(externalList, source, false);
      }
      if (!external.size) externalList.textContent = t('atlas.none');
    } catch {
      if (token === generation && !signal.aborted) externalList.textContent = t('atlas.webError');
    }
  });
  const internet = h(
    'details',
    {},
    h('summary', {}, t('atlas.webSearch')),
    h('p', {}, t('atlas.webWarning')),
    h('label', {}, t('atlas.webQuery'), ' ', query),
    provider,
    apiKey,
    search,
    externalList
  );
  function preview() {
    review.replaceChildren();
    result.replaceChildren();
    if (!selected.size || !question.value.trim()) return;
    const sources = [...selected.values()];
    const prompt = answerPrompt(question.value.trim(), sources);
    const token = ++generation;
    const valid = () => token === generation && !signal.aborted;
    review.append(
      requestPreview(prompt, signal, valid, (response) => {
        const answer = parseAnswer(response, sources.length);
        result.replaceChildren(
          h('p', {}, answer.answer),
          ...answer.sources.map((i) => {
            const path = sources[i - 1]!.path;
            return external.has(path)
              ? h('a', { href: path, target: '_blank', rel: 'noopener noreferrer' }, path)
              : button(path, () => open(path));
          })
        );
        const local = sources.filter((source) => byId.has(source.path));
        if (!host || !local.length) return;
        const changes = h('div');
        const target = h(
          'select',
          { 'aria-label': t('atlas.editTarget') },
          ...local.map((source) => h('option', { value: source.path }, source.path))
        );
        target.onchange = () => changes.replaceChildren();
        const prepare = button(t('atlas.prepareEdit'), async () => {
          const path = target.value;
          const current = () => valid() && target.value === path && changes.isConnected;
          try {
            const targets = [{ path, content: await host.read(path) }];
            if (!current()) return;
            const prompt = editPrompt(question.value.trim(), answer.answer, targets);
            changes.replaceChildren(
              requestPreview(prompt, signal, current, (raw) => {
                const edits = parseEdits(raw, targets);
                changes.replaceChildren(...(edits.length ? edits.map((edit) => previewChange(edit, host)) : [t('atlas.none')]));
              })
            );
          } catch {
            if (current()) changes.textContent = t('atlas.editConflict');
          }
        });
        result.append(h('label', {}, t('atlas.editTarget'), ' ', target), prepare, changes);
      })
    );
  }
  question.oninput = reset;
  return h(
    'section',
    {},
    h('label', {}, t('atlas.question'), question),
    button(t('atlas.findSources'), () => void find()),
    list,
    internet,
    button(t('atlas.reviewSources'), preview),
    review,
    result
  );
}

function requestPreview(
  prompt: ReturnType<typeof answerPrompt>,
  signal: AbortSignal,
  current: () => boolean,
  accept: (response: string) => void
) {
  const settings = loadAiSettings();
  const profile = activeProfile(settings);
  const status = h('span', { role: 'status' });
  const send = button(t('atlas.sendTo', { where: profile.baseUrl || settings.provider, model: profile.model }), async () => {
    if (!current()) return;
    send.disabled = true;
    try {
      let response = '';
      const args = {
        system: prompt.system,
        prompt: prompt.user,
        model: profile.model,
        history: [],
        tools: [],
        signal,
        maxTurns: 1,
        onText: (delta: string) => {
          response += delta;
        },
        onAction: () => {},
      };
      if (settings.provider === 'anthropic') {
        const { createStreamFactory, runAgent } = await import('../../ai/agent');
        await runAgent({ ...args, stream: await createStreamFactory(profile.apiKey), effort: settings.effort });
      } else {
        const { runOpenAiAgent } = await import('../../ai/openai-agent');
        await runOpenAiAgent({ ...args, baseUrl: profile.baseUrl, apiKey: profile.apiKey });
      }
      if (current() && send.isConnected) accept(response);
    } catch {
      if (current()) status.textContent = t('atlas.answerError');
    } finally {
      send.disabled = false;
    }
  });
  return h('section', {}, h('p', {}, t('atlas.sendWarning')), h('pre', {}, prompt.system + '\n\n' + prompt.user), send, status);
}
