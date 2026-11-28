/**
 * ATLAS-001: turning on the meaning of the notes of a folder — the user is
 * told what is downloaded (the embedding model, its size and licence) and
 * that the notes never leave the device, warned on a phone, then the model
 * is downloaded from the published copy of its release, or taken from the
 * files the user picks; every file is checked against its pinned SHA-256
 * by the component, and kept in this browser.
 */
import { button, h, setStatus } from '../../app/dom';
import { t } from '../../i18n';
import { MODEL_MB, MODEL_SITE, setMeaning, type FolderAtlas } from './service';

/** The three files picked by the user, read (the component recognises them by their SHA-256). */
async function pickFiles(): Promise<{ name: string; bytes: Uint8Array }[]> {
  const files = await new Promise<File[]>((resolve) => {
    const input = h('input', { type: 'file', multiple: true, accept: '.gguf,.json' });
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
  return Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
}

const fetchBytes = async (url: string, signal: AbortSignal): Promise<Uint8Array> => {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};

/** Ask, install when needed, and turn the meaning on; true when it is on. */
export async function turnOnMeaning(host: HTMLElement, atlas: FolderAtlas): Promise<boolean> {
  if (await atlas.modelInstalled().catch(() => false)) {
    setMeaning(atlas.key, true);
    return true;
  }
  const { deviceHint } = await import('@semanticatlas/pwo');
  const hint = deviceHint();
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog atlas-consent', 'aria-labelledby': 'atlas-consent-title' });
    const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
    const bar = h('progress', { max: '1', value: '0', hidden: true, 'aria-label': t('atlas.progress') });
    const controller = new AbortController();
    let busy = false;
    const finish = (ok: boolean): void => {
      controller.abort();
      dialog.close();
      dialog.remove();
      resolve(ok);
    };
    const progress = (done: number, total: number): void => {
      bar.hidden = false;
      bar.max = total || 1;
      bar.value = done;
      setStatus(status, t('atlas.downloading', { done: Math.round(done / 1e6), total: Math.round(total / 1e6) }));
    };
    const run = async (source: () => Promise<Parameters<Awaited<ReturnType<FolderAtlas['core']>>['installModel']>[0]>): Promise<void> => {
      if (busy) return;
      busy = true;
      download.disabled = true;
      pick.disabled = true;
      try {
        const core = await atlas.core();
        await core.installModel(await source(), progress);
        setMeaning(atlas.key, true);
        finish(true);
      } catch (e) {
        if (controller.signal.aborted) return;
        bar.hidden = true;
        setStatus(status, t('atlas.installFailed', { message: (e as Error).message }), true);
        busy = false;
        download.disabled = false;
        pick.disabled = false;
      }
    };
    // The published copy of the release: its manifest, then each part (checked, then the whole file).
    const download = button(t('atlas.download', { mb: MODEL_MB }), () =>
      void run(async () => {
        const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(`${MODEL_SITE}manifest.json`, controller.signal))) as { files: { name: string; size: number; sha256: string }[] };
        return { type: 'parts' as const, manifest, read: (name: string) => fetchBytes(`${MODEL_SITE}${name}`, controller.signal) };
      }), { className: 'primary' });
    // Without the network: the three files of the release, downloaded elsewhere.
    const pick = button(t('atlas.pickFiles'), () =>
      void run(async () => {
        const files = await pickFiles();
        if (!files.length) throw new Error(t('atlas.noFiles'));
        return { type: 'files' as const, files };
      }));
    dialog.append(
      h('h2', { id: 'atlas-consent-title' }, t('atlas.consentTitle')),
      h('p', {}, t('atlas.consentWhat')),
      h('p', {}, t('atlas.consentModel', { mb: MODEL_MB })),
      h('p', { class: 'hint' }, t('atlas.consentPrivacy')),
      // ATLAS-001: off on a phone until the user turns it on, after this warning.
      ...(hint.phone || hint.lowMemory ? [h('p', { class: 'hint error', role: 'note' }, t('atlas.phoneWarning'))] : []),
      h('p', { class: 'hint' }, t('atlas.consentFiles'), ' ', h('a', { href: 'https://github.com/SemanticAtlas/semantic-atlas-models/releases/tag/granite-r2-q8_0-v1', target: '_blank', rel: 'noopener noreferrer' }, 'granite-r2-q8_0-v1')),
      bar,
      status,
      h('div', { class: 'dialog-actions' }, button(t('common.cancel'), () => finish(false)), pick, download),
    );
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
}
