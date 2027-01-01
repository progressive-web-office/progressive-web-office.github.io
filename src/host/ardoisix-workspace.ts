import { BUILD } from '../app/build-info';
import type { MountWorkspace, WorkspacePane } from '@progressive-web-office/ardoisix-web';
import engineUrl from '@progressive-web-office/ardoisix-web/base-engine.wasm?url';

declare const __ARDOISIX_SHELL_DIRECTORY__: string;

// MODULE-026 / PLT-004. The frame cannot fetch. Share only compiled code from
// the pinned offline asset. The notebook owns each snapshot's memory.
let propertyEngine: Promise<WebAssembly.Module> | undefined;
function loadPropertyEngine(): Promise<WebAssembly.Module> {
  return propertyEngine ??= fetch(engineUrl, { mode: 'same-origin', redirect: 'error' })
    .then(async response => {
      if (!response.ok) throw new Error('Notebook engine unavailable');
      return WebAssembly.compile(await response.arrayBuffer());
    })
    .catch(error => {
      propertyEngine = undefined;
      throw error;
    });
}

interface NotebookWindow extends Window {
  mountArdoisixWorkspace?: (options: Parameters<MountWorkspace>[1] & {
    openExternal: (href: string) => void;
    loadPropertyEngine: typeof loadPropertyEngine;
  }) => Promise<WorkspacePane>;
}

/** Each instance owns a fresh document because the shared desktop editor uses document-wide listeners. */
export const mountDesktopWorkspace: MountWorkspace = async (container, options) => {
  const frame = document.createElement('iframe');
  frame.title = 'Espace de notes Ardoisix';
  const directory = import.meta.env.DEV ? 'ardoisix-shell' : __ARDOISIX_SHELL_DIRECTORY__;
  frame.src = new URL('./' + directory + '/index.html', document.baseURI).href;
  frame.referrerPolicy = 'no-referrer';
  frame.sandbox.add('allow-scripts', 'allow-same-origin', 'allow-modals');
  frame.style.visibility = 'hidden';
  try {
    await new Promise<void>((ready, fail) => {
      const timer = window.setTimeout(() => fail(new Error('Notebook loading timed out')), 30000);
      frame.onload = () => { clearTimeout(timer); ready(); };
      frame.onerror = () => { clearTimeout(timer); fail(new Error('Notebook document unavailable')); };
      container.append(frame);
    });
    const child = frame.contentWindow as NotebookWindow | null;
    if (child?.location.href !== frame.src || !child.mountArdoisixWorkspace) throw new Error('Notebook entry unavailable');
    const repository = 'https://github.com/progressive-web-office/ardoisix-web';
    const pwo = 'https://github.com/progressive-web-office/progressive-web-office.github.io';
    const aboutLinks = new Set([repository, repository+'#readme', repository+'/commits/main/', repository+'/issues/new',
      repository+'/blob/main/LICENSE', 'https://github.com/s-celles', pwo, pwo+'/commit/'+BUILD.commit,
      ...BUILD.dependencies.map(component => component.url).filter(Boolean)]);
    const openExternal = (href: string) => {
      if (!aboutLinks.has(href)) return;
      const url = new URL(href);
      if (url.protocol === 'https:' && !url.username && !url.password && window.navigator.userActivation?.isActive)
        window.open(url.href, '_blank', 'noopener,noreferrer');
    };
    const pane = await child.mountArdoisixWorkspace({...options,openExternal,loadPropertyEngine});
    const lifetime = new AbortController();
    document.addEventListener('keydown', event => {
      if (!frame.isConnected || document.querySelector('dialog[open], .aw-notebook details[open]')) return;
      if (event.target === document.body || event.target === frame || container.contains(event.target as Node))
        pane.handleShortcut?.(event);
    }, {capture:true,signal:lifetime.signal});
    frame.style.visibility = 'visible';
    frame.focus({preventScroll:true});
    return { ...pane, dispose() { lifetime.abort(); try { pane.dispose(); } finally { frame.remove(); } } };
  } catch (error) {
    frame.remove();
    throw error;
  }
};
