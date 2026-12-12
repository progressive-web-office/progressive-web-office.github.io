/**
 * EMBED-008: waiting for a sandbox frame to start. The Content-Security-Policy
 * of a host application's window may forbid the frame or its script; nothing
 * tells the page so, except that the frame loads without ever starting.
 */
import { t } from '../i18n';

/** How long a loaded frame may take to say it started (its message is sent while it loads). */
const GRACE_MS = 5000;

export interface SandboxStart {
  /** Rejected when the frame is forbidden, or stopped first. */
  ready: Promise<void>;
  /** The frame said it started. */
  started(): void;
  stop(reason: string): void;
}

export function sandboxReady(frame: HTMLIFrameElement): SandboxStart {
  let started!: () => void;
  let fail!: (err: Error) => void;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = new Promise<void>((resolve, reject) => {
    started = resolve;
    fail = reject;
  }).finally(() => clearTimeout(timer));
  // Stopped with nobody waiting any more: not an unhandled error.
  ready.catch(() => undefined);
  frame.addEventListener('load', () => {
    timer ??= setTimeout(() => fail(new Error(t('code.forbidden'))), GRACE_MS);
  });
  return { ready, started, stop: (reason) => fail(new Error(reason)) };
}
