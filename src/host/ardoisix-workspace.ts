import type { MountWorkspace, WorkspacePane } from '@progressive-web-office/ardoisix-web';

interface NotebookWindow extends Window {
  mountArdoisixWorkspace?: (options: Parameters<MountWorkspace>[1]) => Promise<WorkspacePane>;
}

/** Each instance owns a fresh document because the shared desktop editor uses document-wide listeners. */
export const mountDesktopWorkspace: MountWorkspace = async (container, options) => {
  const frame = document.createElement('iframe');
  frame.title = 'Espace de notes Ardoisix';
  frame.src = new URL('./ardoisix-shell/index.html', document.baseURI).href;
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
    const pane = await child.mountArdoisixWorkspace(options);
    frame.style.visibility = 'visible';
    return { ...pane, dispose() { try { pane.dispose(); } finally { frame.remove(); } } };
  } catch (error) {
    frame.remove();
    throw error;
  }
};
