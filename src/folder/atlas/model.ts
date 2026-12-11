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
import { HOST_MODEL_IDS, hostModelSource } from './host-model';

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

/** EMBED-008: a site not reached says why (offline, or a window allowing no download), not only "Failed to fetch". */
async function reach(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new Error(t('atlas.unreachable', { site: new URL(url).host }));
  }
}

const fetchBytes = async (url: string, signal: AbortSignal): Promise<Uint8Array> => {
  const r = await reach(url, { signal });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};

/** Ask, install when needed, and turn the meaning on; true when it is on. */
export async function turnOnMeaning(host: HTMLElement, atlas: FolderAtlas, configure = false): Promise<boolean> {
  if (!configure && (await atlas.modelInstalled().catch(() => false))) {
    setMeaning(atlas.key, true);
    return true;
  }
  const { MODELS, deviceHint } = await import('@semanticatlas/pwo');
  const hint = deviceHint();
  const ids = Object.keys(MODELS) as (keyof typeof MODELS)[];
  const model = h(
    'select',
    { 'aria-label': t('atlas.indexModel') },
    ...ids.filter((id) => !MODELS[id].desktopOnly || !hint.phone).map((id) => h('option', { value: id }, MODELS[id].name))
  );
  model.value = atlas.model;
  if (model.selectedIndex < 0) model.selectedIndex = 0;
  const threads = h(
    'select',
    { 'aria-label': t('atlas.threads') },
    ...Array.from(
      {
        length: globalThis.crossOriginIsolated && !hint.phone ? Math.min(8, Math.max(1, navigator.hardwareConcurrency || 1)) : 1,
      },
      (_, i) => h('option', { value: i }, String(i + 1))
    )
  );
  threads.value = String(atlas.helpers);
  if (threads.selectedIndex < 0) threads.selectedIndex = 0;
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog atlas-consent', 'aria-labelledby': 'atlas-consent-title' });
    const status = h('p', { class: 'hint', role: 'status' });
    const details = h('p'),
      origin = h('p', { class: 'hint' });
    const bar = h('progress', { value: 0, max: 1, hidden: true, 'aria-label': t('atlas.progress') });
    const controller = new AbortController();
    let busy = false;
    const finish = (ok: boolean) => {
      controller.abort();
      dialog.close();
      dialog.remove();
      resolve(ok);
    };
    const download = button(t('atlas.download', { mb: MODEL_MB }), () => void run('download'), { className: 'primary' });
    const pick = button(t('atlas.pickFiles'), () => void run('files'));
    const use = button(t('atlas.useInstalled'), () => void run('installed'));
    function refresh() {
      const spec = MODELS[model.value as keyof typeof MODELS];
      const granite = spec.id === 'granite-r2-q8_0';
      const mb = granite ? MODEL_MB : Math.ceil(spec.totalBytes / 1e6);
      download.textContent = download.title = t('atlas.download', { mb });
      details.textContent = granite
        ? t('atlas.consentModel', { mb })
        : t('atlas.alternativeModel', { name: spec.name, mb, license: spec.license });
      const url = granite
        ? 'https://github.com/SemanticAtlas/semantic-atlas-models/releases/tag/granite-r2-q8_0-v1'
        : spec.sourceUrl;
      origin.replaceChildren(
        t('atlas.consentFiles'),
        ' ',
        h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, spec.release)
      );
      use.hidden = true;
      status.textContent = '';
      // Check the shared model store without replacing the live graph engine.
      void atlas
        .createCore(spec.id as keyof typeof MODELS)
        .then(async (core) => {
          try {
            const installed = await core.modelInstalled();
            if (!controller.signal.aborted && model.value === spec.id) use.hidden = !installed;
          } finally {
            core.dispose();
          }
        })
        .catch(() => undefined);
    }
    async function run(source: 'download' | 'files' | 'installed') {
      if (busy) return;
      const id = model.value as keyof typeof MODELS;
      const spec = MODELS[id];
      busy = true;
      for (const control of [model, threads, download, pick, use]) control.disabled = true;
      let core: Awaited<ReturnType<typeof atlas.createCore>> | undefined;
      try {
        // Open the file chooser synchronously in the button gesture.
        const files = source === 'files' ? pickFiles() : undefined;
        core = await atlas.createCore(id);
        const progress = (done: number, total: number) => {
          bar.hidden = false;
          bar.max = total || 1;
          bar.value = done;
          setStatus(status, t('atlas.downloading', { done: Math.round(done / 1e6), total: Math.round(total / 1e6) }));
        };
        if (files) {
          const selected = await files;
          if (!selected.length) throw new Error(t('atlas.noFiles'));
          if (controller.signal.aborted) return;
          await core.installModel({ type: 'files', files: selected }, progress);
        } else if (source === 'download' && atlas.models && HOST_MODEL_IDS[id]) {
          // EMBED-014: the host asks the user, downloads and checks the model; it is read from the host.
          const models = atlas.models;
          const files = await models.ensure(HOST_MODEL_IDS[id]!);
          if (!files) throw new Error(t('atlas.hostNoModel'));
          if (controller.signal.aborted) return;
          await core.installModel(hostModelSource(files, (sha256, start, end) => models.read(sha256, start, end)), progress);
        } else if (source === 'download' && id === 'granite-r2-q8_0') {
          const manifest = JSON.parse(
            new TextDecoder().decode(await fetchBytes(MODEL_SITE + 'manifest.json', controller.signal))
          );
          await core.installModel(
            { type: 'parts', manifest, read: (name) => fetchBytes(MODEL_SITE + name, controller.signal) },
            progress
          );
        } else if (source === 'download') {
          await core.installModel(
            {
              type: 'transport',
              signal: controller.signal,
              transport: async (url, range) => {
                const response = await reach(url, {
                  headers: { Range: 'bytes=' + range.start + '-' + range.end },
                  signal: controller.signal,
                  credentials: 'omit',
                  referrerPolicy: 'no-referrer',
                });
                if (!response.ok) throw new Error(response.statusText);
                return { status: response.status, bytes: await response.arrayBuffer() };
              },
            },
            progress
          );
        } else if (!(await core.modelInstalled())) throw new Error(spec.name);
        if (controller.signal.aborted) return;
        atlas.configure(id, Number(threads.value));
        setMeaning(atlas.key, true);
        finish(true);
      } catch (error) {
        if (!controller.signal.aborted) setStatus(status, t('atlas.installFailed', { message: (error as Error).message }), true);
      } finally {
        core?.dispose();
        busy = false;
        bar.hidden = true;
        for (const control of [model, threads, download, pick, use]) control.disabled = false;
      }
    }
    model.onchange = refresh;
    dialog.append(
      h('h2', { id: 'atlas-consent-title' }, t('atlas.consentTitle')),
      h('p', {}, t('atlas.consentWhat')),
      h('label', {}, t('atlas.indexModel'), ' ', model),
      h('label', {}, t('atlas.threads'), ' ', threads),
      details,
      h('p', { class: 'hint' }, t('atlas.consentPrivacy')),
      ...(hint.phone || hint.lowMemory ? [h('p', { class: 'hint error' }, t('atlas.phoneWarning'))] : []),
      origin,
      bar,
      status,
      h(
        'div',
        { class: 'dialog-actions' },
        button(t('common.cancel'), () => finish(false)),
        pick,
        download,
        use
      )
    );
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    host.append(dialog);
    dialog.showModal();
    refresh();
  });
}
