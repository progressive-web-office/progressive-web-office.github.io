/**
 * EMBED-027: the WebDAV synchronisation settings of a host's vault, a view
 * the host application mounts in its own settings (its `element`), fed by the
 * host object it is given and nothing else: the state, the address, the user
 * name and the password (never filled, emptied once saved), Save, Forget and
 * Synchronise now, and the result. Everything is told in the page; a host
 * method that throws or rejects gives the general message.
 */
import { button, h, setStatus } from '../app/dom';
import { t } from '../i18n';
import { syncConflictLines, syncErrorMessage, syncLabel, syncStatusMessage, syncSummaryMessage, validateWebdavUrl, type SyncHost, type SyncRun } from './sync-model';

let fieldIds = 0;

/** A call of the host, its throwing and rejecting turned into a failure. */
async function ask<T>(call: () => T | Promise<T>): Promise<T | { ok: false; error?: string }> {
  try {
    const answer = await call();
    return answer && typeof answer === 'object' ? answer : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** EMBED-027: a synchronisation, labelled with the local date and time; its message and conflict lines. */
async function run(host: SyncHost): Promise<{ ok: boolean; message: string; lines: string[] }> {
  const answer = (await ask(() => host.sync(syncLabel()))) as SyncRun;
  if (!answer.ok) return { ok: false, message: syncErrorMessage(answer.error), lines: [] };
  return { ok: true, message: syncSummaryMessage(answer.summary), lines: syncConflictLines(answer.summary) };
}

/** EMBED-027: a synchronisation for a command of the host's palette; resolves with what to show in a notice, never rejects. */
export function syncNow(host: SyncHost): Promise<{ ok: boolean; message: string; lines: string[] }> {
  return run(host);
}

export class SyncSettingsView {
  readonly element: HTMLElement;
  private readonly state = h('p', { class: 'host-sync-state' });
  private readonly url = h('input', { type: 'url', autocomplete: 'url', spellcheck: 'false', placeholder: 'https://…/', inputmode: 'url' });
  private readonly username = h('input', { type: 'text', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'none' });
  private readonly password = h('input', { type: 'password', autocomplete: 'new-password' });
  private readonly result = h('p', { class: 'host-sync-result', role: 'status', 'aria-live': 'polite' });
  private readonly conflicts = h('ul', { class: 'host-sync-conflicts', 'aria-label': t('hostsync.conflictsLabel'), hidden: true });
  private readonly buttons: HTMLButtonElement[];

  constructor(private readonly host: SyncHost) {
    const save = h('button', { type: 'submit', class: 'primary' }, t('hostsync.save'));
    const forget = button(t('hostsync.forget'), () => void this.forget());
    const sync = button(t('hostsync.syncNow'), () => void this.sync());
    this.buttons = [save, forget, sync];
    const field = (label: string, input: HTMLInputElement): HTMLElement => {
      input.id = `host-sync-${++fieldIds}`;
      return h('label', { for: input.id }, label, input);
    };
    const form = h(
      'form',
      { class: 'host-sync-form', novalidate: true },
      field(t('hostsync.url'), this.url),
      field(t('hostsync.username'), this.username),
      field(t('hostsync.password'), this.password),
      h('div', { class: 'host-sync-actions' }, save, forget, sync),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.save();
    });
    this.element = h('section', { class: 'host-sync', 'aria-label': t('hostsync.title') }, this.state, form, this.result, this.conflicts);
    void this.refresh();
  }

  /** EMBED-027: read the state from the host again and draw it, the fields with it, the last result cleared (when the vault changes). */
  async refresh(): Promise<void> {
    this.show('');
    const status = await ask(() => this.host.status());
    if (!('configured' in status)) {
      this.state.textContent = t('hostsync.statusUnknown');
      return;
    }
    this.state.textContent = syncStatusMessage(status);
    this.url.value = status.configured ? (status.url ?? '') : '';
    this.username.value = status.configured ? (status.username ?? '') : '';
    this.password.value = '';
  }

  private show(message: string, error = false, lines: string[] = []): void {
    setStatus(this.result, message, error);
    this.conflicts.replaceChildren(...lines.map((line) => h('li', {}, line)));
    this.conflicts.hidden = lines.length === 0;
  }

  /** The buttons disabled while the host works. */
  private async busy(message: string, work: () => Promise<void>): Promise<void> {
    if (this.buttons[0]!.disabled) return;
    for (const b of this.buttons) b.disabled = true;
    this.show(message);
    try {
      await work();
    } finally {
      for (const b of this.buttons) b.disabled = false;
    }
  }

  private async save(): Promise<void> {
    const checked = validateWebdavUrl(this.url.value);
    if (!checked.ok) {
      this.show(checked.message, true);
      this.url.focus();
      return;
    }
    await this.busy(t('hostsync.saving'), async () => {
      const answer = await ask(() => this.host.save({ url: checked.url, username: this.username.value.trim(), password: this.password.value }));
      if (!answer.ok) return this.show(syncErrorMessage(answer.error), true);
      await this.refresh();
      this.show(t('hostsync.saved'));
    });
  }

  private async forget(): Promise<void> {
    await this.busy(t('hostsync.forgetting'), async () => {
      const answer = await ask(() => this.host.forget());
      if (!answer.ok) return this.show(syncErrorMessage(answer.error), true);
      await this.refresh();
      this.show(t('hostsync.forgotten'));
    });
  }

  private async sync(): Promise<void> {
    await this.busy(t('hostsync.syncing'), async () => {
      const { ok, message, lines } = await run(this.host);
      this.show(message, !ok, lines);
    });
  }
}
