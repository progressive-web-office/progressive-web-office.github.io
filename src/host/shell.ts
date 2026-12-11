/**
 * EMBED-007, EMBED-010: what PWO gives the host application to follow and drive it: the
 * open note, the notes of the vault, and what happens to them. Notes are
 * named by their paths in the vault.
 */
import type { HostVaultProvider } from './vault-provider';

export interface HostEvents {
  /** A note was opened, or opened again. */
  open: { path: string };
  /** The host saved a note. */
  save: { path: string };
  /** A note or a folder was renamed; the notes of a folder follow it. */
  rename: { from: string; to: string; kind: 'file' | 'directory' };
  /** A note, or a folder with its notes, was deleted. */
  delete: { path: string; kind: 'file' | 'directory' };
}

export interface HostShell {
  /** The path of the open note. */
  current(): string | undefined;
  /** The paths of the notes, sorted, as last listed. */
  notes(): string[];
  /** The host's identifier of a note. */
  idOf(path: string): string | undefined;
  /** Open a note; false when another one stays open (the user kept its changes, or the note cannot be read). */
  open(path: string): Promise<boolean>;
  /** Show a note in the tree. */
  reveal(path: string): Promise<void>;
  /**
   * The host changed its vault: list it again and update the tree and the
   * links (EMBED-010). The open note is left as it is.
   */
  sync(): Promise<void>;
  /** Hear of an event; the function returned stops it. */
  on<K extends keyof HostEvents>(event: K, listener: (detail: HostEvents[K]) => void): () => void;
}

/** What the shell needs of the application. */
export interface ShellActions {
  current(): string | undefined;
  open(path: string): Promise<void>;
  reveal(path: string): Promise<void>;
  /** Show the vault as it is now. */
  refresh(): Promise<void>;
}

export type Emit = <K extends keyof HostEvents>(event: K, detail: HostEvents[K]) => void;

/** The host's page when no note is open: drawn in `container`; `signal` is aborted when the page goes. */
export type StartPage = (container: HTMLElement, signal: AbortSignal) => void;

export function createHostShell(provider: HostVaultProvider, app: ShellActions): { shell: HostShell; emit: Emit } {
  const listeners = new Map<keyof HostEvents, Set<(detail: never) => void>>();
  const shell: HostShell = Object.freeze({
    current: () => app.current(),
    notes: () => provider.paths(),
    idOf: (path: string) => provider.noteId(path),
    open: async (path: string) => {
      await app.open(path);
      return app.current() === path;
    },
    reveal: (path: string) => app.reveal(path),
    sync: async () => {
      provider.invalidate();
      await app.refresh();
    },
    on: <K extends keyof HostEvents>(event: K, listener: (detail: HostEvents[K]) => void) => {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
      return () => void set.delete(listener);
    },
  });
  const emit: Emit = (event, detail) => {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      try {
        listener(detail as never);
      } catch (err) {
        // The host's own error: PWO goes on.
        console.error(err);
      }
    }
  };
  return { shell, emit };
}
