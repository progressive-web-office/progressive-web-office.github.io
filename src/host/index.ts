/**
 * EMBED-004: the host application PWO runs in (the Ardoisix desktop and
 * mobile applications), if any. It sets `globalThis.pwoHost` — or a promise
 * of it — before the application starts.
 */
import type { HostShell, StartPage } from './shell';
import { isNotebookHost, type NotebookHost } from './vault-provider';

export interface HostApplication {
  /** The vault: its notes and folders, kept by the host. */
  notes: NotebookHost;
  /** The name of the vault, shown above its notes. */
  label?: string;
  /** EMBED-007: called once the vault is open, with what follows and drives PWO. */
  ready?(shell: HostShell): void;
  /** EMBED-007: the host's page when no note is open, instead of PWO's start screen. */
  startPage?: StartPage;
}

export async function hostApplication(scope: { pwoHost?: unknown } = globalThis as { pwoHost?: unknown }): Promise<HostApplication | undefined> {
  const host = (await scope.pwoHost) as Partial<HostApplication> | undefined;
  if (host === undefined || host === null) return undefined;
  if (!isNotebookHost(host.notes)) throw new Error('pwoHost.notes is not a notebook host (EMBED-004)');
  return {
    notes: host.notes,
    ...(typeof host.label === 'string' && host.label ? { label: host.label } : {}),
    ...(typeof host.ready === 'function' ? { ready: host.ready } : {}),
    ...(typeof host.startPage === 'function' ? { startPage: host.startPage } : {}),
  };
}
