import { button, h } from '../../app/dom';
import { askConfirm } from '../../app/dialogs';
import { t } from '../../i18n';
import {
  atlasEnabled,
  canRunPlugin,
  importPlugin,
  listPlugins,
  MAX_PACKAGE_BYTES,
  parsePlugin,
  removePlugin,
  setAtlasEnabled,
  setPluginEnabled,
  type InstalledPlugin,
} from './registry';

function dialog(title: string, body: HTMLElement): HTMLDialogElement {
  const el = h(
    'dialog',
    { class: 'dialog graph-plugins', 'aria-label': title },
    h('h2', {}, title),
    body,
    h(
      'div',
      { class: 'dialog-actions' },
      button(t('common.close'), () => el.close())
    )
  );
  el.addEventListener('close', () => el.remove(), { once: true });
  document.body.append(el);
  el.showModal();
  return el;
}
function disclosure(p: InstalledPlugin): string {
  return [
    p.name + ' · ' + p.version,
    t('plugins.author', { name: p.author }),
    t('plugins.risk'),
    t(p.permissions.includes('note-text') ? 'plugins.textAccess' : 'plugins.graphAccess'),
  ].join('\n\n');
}
export function manageGraphPlugins(launch: (p: InstalledPlugin) => void, changed: () => void): void {
  const body = h('section');
  const el = dialog(t('plugins.title'), body);
  const status = h('p', { role: 'status' });
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  function run(action: () => void) {
    try {
      action();
      render();
      changed();
    } catch {
      status.textContent = t('plugins.storeError');
    }
  }
  /** A switch; `ask` may refuse the change, then the switch is shown as it was. */
  function toggle(label: string, checked: boolean, update: (value: boolean) => void, ask?: (value: boolean) => Promise<boolean>) {
    const box = h('input', { type: 'checkbox', checked });
    box.onchange = async () => {
      const value = box.checked;
      if (ask && !(await ask(value))) return render();
      run(() => update(value));
    };
    return h('label', {}, box, ' ', label);
  }
  function render() {
    body.replaceChildren(
      toggle(t('plugins.bundled'), atlasEnabled(), setAtlasEnabled),
      status,
      file,
      button(t('plugins.import'), () => file.click())
    );
    for (const p of listPlugins()) {
      const row = h(
        'section',
        { class: 'graph-plugin-entry' },
        h('h3', {}, p.name),
        h('p', {}, p.version, ' · ', t('plugins.author', { name: p.author })),
        toggle(t('plugins.enabled'), p.enabled, (on) => setPluginEnabled(p.id, on), async (on) => !on || (await askConfirm(disclosure(p) + '\n\n' + t('plugins.enableAsk')))),
        button(t('common.remove'), async () => {
          if (await askConfirm(t('plugins.removeAsk', { name: p.name }))) run(() => removePlugin(p.id));
        })
      );
      if (p.enabled)
        row.append(
          button(t('common.open'), async () => {
            if (!(await askConfirm(disclosure(p) + '\n\n' + t('plugins.openAsk')))) return;
            el.close();
            launch(p);
          })
        );
      body.append(row);
    }
  }
  file.onchange = async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    try {
      if (chosen.size > MAX_PACKAGE_BYTES) throw new Error('size');
      const p = parsePlugin(await chosen.text());
      importPlugin(p);
      status.textContent = t('plugins.imported', { name: p.name });
      render();
    } catch {
      status.textContent = t('plugins.importError');
    }
  };
  try {
    render();
  } catch {
    body.append(status);
    status.textContent = t('plugins.storeError');
  }
}

export interface PluginGraph {
  nodes: { id: string; label: string; text?: string }[];
  edges: { from: string; to: string }[];
}
export function openPersonalGraph(p: InstalledPlugin, graph: PluginGraph, openNote: (id: string) => void) {
  const frame = h('iframe', { sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', title: p.name });
  const body = h('section', {}, frame);
  const el = dialog(p.name, body);
  const ids = new Set(graph.nodes.map((n) => n.id));
  const open = button(t('atlas.open'), () => {
    if (selected) {
      el.close();
      openNote(selected);
    }
  });
  let selected: string | null = null;
  open.hidden = true;
  body.append(open);
  const revoked = () => {
    if (canRunPlugin(p)) return false;
    el.close();
    return true;
  };
  window.addEventListener('storage', revoked);
  el.addEventListener('close', () => window.removeEventListener('storage', revoked), { once: true });
  let started = false;
  const onMessage = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || e.origin !== 'null') return;
    if (!started && e.data?.type === 'pwo.graph.ready' && e.ports[0]) {
      if (revoked()) {
        e.ports[0].close();
        return;
      }
      started = true;
      e.ports[0].postMessage({ html: p.html, graph });
      e.ports[0].close();
      return;
    }
    if (e.data?.type !== 'pwo.graph.select' || !ids.has(e.data.id)) return;
    selected = e.data.id as string;
    open.hidden = false;
    open.textContent = t('atlas.open') + ' · ' + selected;
  };
  window.addEventListener('message', onMessage);
  el.addEventListener('close', () => window.removeEventListener('message', onMessage), { once: true });
  frame.src = import.meta.env.BASE_URL + 'graph-plugin.html';
}
